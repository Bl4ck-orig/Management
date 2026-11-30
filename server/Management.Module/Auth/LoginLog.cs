using System.Collections.Concurrent;
using Microsoft.EntityFrameworkCore;
using Management.Module.Data;
using Management.Module.Geo;
using Platform;

namespace Management.Module.Auth;

/// <summary>
/// Notes every sign-in attempt for Management → Anmeldeversuche (kept 90 days). Wrong passwords per IP are already
/// capped by the rate limit; blocked attempts are noted at most once a minute per IP, so a flood can't fill the database.
/// </summary>
public static class LoginLog
{
    private static readonly TimeSpan Keep = TimeSpan.FromDays(90);
    private static readonly ConcurrentDictionary<string, DateTime> LastBlocked = new();

    public static async Task WriteAsync(ManagementDb db, HttpContext http, string email, Guid? userId, LoginResult result, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        db.LoginAttempts.Add(new LoginAttempt
        {
            At = now,
            Email = Truncate(email.Trim().ToLowerInvariant(), Limits.Email),
            UserId = userId,
            Result = result,
            Ip = http.Connection.RemoteIpAddress?.ToString() ?? "",
            UserAgent = Truncate(http.Request.Headers.UserAgent.ToString(), Limits.UserAgent),
            // Looked up locally (db-ip.com database on the server) – no address leaves the server.
            Location = Truncate(http.RequestServices.GetService<GeoIp>()?.Locate(http.Connection.RemoteIpAddress) ?? "", Limits.Location),
        });
        await db.SaveChangesAsync(ct);

        // Now and then: forget what's older than 90 days.
        if (Random.Shared.Next(100) == 0) await db.LoginAttempts.Where(a => a.At < now - Keep).ExecuteDeleteAsync(ct);
    }

    /// <summary>The rate limit rejected a sign-in: note it (once a minute per IP), with the e-mail if the body has one.</summary>
    public static async Task WriteBlockedAsync(HttpContext http, CancellationToken ct)
    {
        var key = ClientAddress.LimitKey(http.Connection.RemoteIpAddress);
        var now = DateTime.UtcNow;
        if (LastBlocked.TryGetValue(key, out var last) && now - last < TimeSpan.FromMinutes(1)) return;
        LastBlocked[key] = now;
        if (LastBlocked.Count > 10_000) LastBlocked.Clear(); // don't grow without bound under a distributed attack

        var email = "";
        try
        {
            if (http.Request.HasJsonContentType())
            {
                var body = await http.Request.ReadFromJsonAsync<EmailOnly>(ct);
                email = body?.Email ?? "";
            }
        }
        catch (Exception e) when (e is System.Text.Json.JsonException or InvalidOperationException or IOException or BadHttpRequestException)
        {
            // no usable body – note the attempt without e-mail
        }

        using var scope = http.RequestServices.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ManagementDb>();
        var userId = email.Length > 0
            ? await db.Users.Where(u => u.Email == email.Trim().ToLowerInvariant()).Select(u => (Guid?)u.Id).FirstOrDefaultAsync(ct)
            : null;
        await WriteAsync(db, http, email, userId, LoginResult.Blocked, ct);
    }

    private sealed record EmailOnly(string? Email);

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];
}
