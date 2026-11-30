using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using MaxMind.Db;
using Platform;

namespace Management.Module.Geo;

/// <summary>
/// Where an IP address is – looked up in the free "IP to City Lite" database of db-ip.com (CC BY 4.0), which lives on
/// the server (&lt;data&gt;/geoip). No address is sent anywhere. Accuracy: city or region; mobile networks often only coarse.
/// </summary>
public sealed class GeoIp : IDisposable
{
    private const string Prefix = "dbip-city-lite-";
    private static readonly HttpClient Http = new()
    {
        Timeout = TimeSpan.FromMinutes(10),
        DefaultRequestHeaders = { { "User-Agent", "codeblack-platform/1.0" } },
    };

    private readonly string _directory;
    private readonly ILogger<GeoIp> _log;
    private Reader? _reader;
    private string? _month;

    public GeoIp(DataDirectory data, ILogger<GeoIp> log)
    {
        _directory = Path.Combine(data.Path, "geoip");
        _log = log;
        // The newest database already on disk (no network needed at startup).
        var newest = Directory.Exists(_directory)
            ? Directory.GetFiles(_directory, $"{Prefix}*.mmdb").Order(StringComparer.Ordinal).LastOrDefault()
            : null;
        if (newest is not null) TryOpen(newest);
    }

    /// <summary>"Hannover, Niedersachsen, Deutschland", "Lokales Netz", or null if unknown.</summary>
    public string? Locate(IPAddress? address)
    {
        if (address is null) return null;
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (IsLocal(address)) return "Lokales Netz";

        var reader = Volatile.Read(ref _reader);
        if (reader is null) return null;
        try
        {
            var record = reader.Find<Dictionary<string, object>>(address);
            if (record is null) return null;
            var subdivisions = record.GetValueOrDefault("subdivisions") as IList<object>;
            var region = NameOf(subdivisions?.FirstOrDefault());
            if (region is not null && GermanStates.TryGetValue(region, out var german)) region = german;
            string?[] parts = [NameOf(record.GetValueOrDefault("city")), region, NameOf(record.GetValueOrDefault("country"))];

            var names = new List<string>();
            foreach (var part in parts)
            {
                if (string.IsNullOrWhiteSpace(part)) continue;
                // "Berlin (Bezirk Tempelhof-Schöneberg), Berlin" – once is enough.
                if (names.Any(n => n.Equals(part, StringComparison.OrdinalIgnoreCase)
                                   || n.StartsWith(part + " ", StringComparison.OrdinalIgnoreCase))) continue;
                names.Add(part);
            }
            return names.Count == 0 ? null : string.Join(", ", names);
        }
        catch (Exception e)
        {
            // Runs during sign-in: a broken lookup must never break the login itself.
            _log.LogWarning(e, "Location lookup failed.");
            return null;
        }
    }

    /// <summary>The free database names German states only in English ("Lower Saxony", "State of Berlin").</summary>
    private static readonly Dictionary<string, string> GermanStates = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Baden-Wurttemberg"] = "Baden-Württemberg",
        ["Bavaria"] = "Bayern",
        ["State of Berlin"] = "Berlin",
        ["Land Berlin"] = "Berlin",
        ["Free Hanseatic City of Bremen"] = "Bremen",
        ["Free and Hanseatic City of Hamburg"] = "Hamburg",
        ["Hesse"] = "Hessen",
        ["Lower Saxony"] = "Niedersachsen",
        ["Mecklenburg-Western Pomerania"] = "Mecklenburg-Vorpommern",
        ["North Rhine-Westphalia"] = "Nordrhein-Westfalen",
        ["Rhineland-Palatinate"] = "Rheinland-Pfalz",
        ["Saxony"] = "Sachsen",
        ["Saxony-Anhalt"] = "Sachsen-Anhalt",
        ["Thuringia"] = "Thüringen",
    };

    /// <summary>German name if the database has one, otherwise English.</summary>
    private static string? NameOf(object? node)
    {
        if (node is not IDictionary<string, object> entry
            || !entry.TryGetValue("names", out var value)
            || value is not IDictionary<string, object> names) return null;
        return (names.TryGetValue("de", out var german) ? german : names.TryGetValue("en", out var english) ? english : null) as string;
    }

    private static bool IsLocal(IPAddress address)
    {
        if (IPAddress.IsLoopback(address)) return true;
        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            var b = address.GetAddressBytes();
            return b[0] == 10
                   || (b[0] == 172 && b[1] is >= 16 and <= 31)
                   || (b[0] == 192 && b[1] == 168)
                   || (b[0] == 169 && b[1] == 254)
                   || (b[0] == 100 && b[1] is >= 64 and <= 127); // carrier-grade NAT
        }
        return address.IsIPv6LinkLocal || address.IsIPv6SiteLocal || address.IsIPv6UniqueLocal;
    }

    /// <summary>
    /// Gets this month's database if we don't have it yet (db-ip.com publishes one at the start of each month; until then
    /// last month's is fine). The file is about 60 MB packed; it is downloaded at most once a month.
    /// </summary>
    public async Task UpdateAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        foreach (var month in new[] { $"{now:yyyy-MM}", $"{now.AddMonths(-1):yyyy-MM}" })
        {
            if (_month == month) return; // already the newest one that exists
            var target = Path.Combine(_directory, $"{Prefix}{month}.mmdb");
            if (!File.Exists(target) && !await DownloadAsync(month, target, ct)) continue;
            if (TryOpen(target))
            {
                Cleanup(target);
                return;
            }
            File.Delete(target); // broken file: fetch it again next time
        }
    }

    private async Task<bool> DownloadAsync(string month, string target, CancellationToken ct)
    {
        var url = $"https://download.db-ip.com/free/{Prefix}{month}.mmdb.gz";
        using var response = await Http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return false; // not published yet
        response.EnsureSuccessStatusCode();

        Directory.CreateDirectory(_directory);
        var temporary = target + ".download";
        await using (var source = await response.Content.ReadAsStreamAsync(ct))
        await using (var unzip = new GZipStream(source, CompressionMode.Decompress))
        await using (var file = File.Create(temporary))
        {
            await unzip.CopyToAsync(file, ct);
        }
        File.Move(temporary, target, overwrite: true);
        _log.LogInformation("Location database {Month} downloaded from db-ip.com.", month);
        return true;
    }

    private bool TryOpen(string file)
    {
        try
        {
            var reader = new Reader(file, FileAccessMode.MemoryMapped);
            var old = Interlocked.Exchange(ref _reader, reader);
            _month = Path.GetFileNameWithoutExtension(file)[Prefix.Length..];
            // Lookups that still use the old one get a moment to finish.
            if (old is not null) _ = Task.Delay(TimeSpan.FromMinutes(1)).ContinueWith(_ => old.Dispose(), TaskScheduler.Default);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDatabaseException or ArgumentException)
        {
            _log.LogWarning(e, "Location database {File} could not be opened.", file);
            return false;
        }
    }

    /// <summary>Removes older months (on Windows a file still in use stays until the next round).</summary>
    private void Cleanup(string keep)
    {
        foreach (var file in Directory.GetFiles(_directory, $"{Prefix}*"))
        {
            if (string.Equals(file, keep, StringComparison.Ordinal)) continue;
            try
            {
                File.Delete(file);
            }
            catch (IOException)
            {
                // still mapped – next time
            }
        }
    }

    public void Dispose() => _reader?.Dispose();
}

/// <summary>Checks twice a day whether a newer location database is out (Taskboard:GeoIp:Enabled = false switches it off).</summary>
public sealed class GeoIpUpdater(GeoIp geo, ILogger<GeoIpUpdater> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken); // let the server start first
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await geo.UpdateAsync(stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                log.LogWarning(e, "Updating the location database failed; trying again later.");
            }
            await Task.Delay(TimeSpan.FromHours(12), stoppingToken);
        }
    }
}
