using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Management.Module.Api;
using Management.Module.Auth;
using Management.Module.Data;
using Management.Module.Geo;
using Platform;

namespace Management.Module;

/// <summary>
/// Management: accounts, sign-in (one cookie for all apps on the domain), roles, start passwords and the sign-in
/// attempts with their location. The other modules only know people through <see cref="IUserDirectory"/>.
/// </summary>
public sealed class ManagementModule : PlatformModule
{
    public const string ModuleName = "Management";

    public override string Name => ModuleName;

    public override Type DbContextType => typeof(ManagementDb);

    public override void AddServices(IServiceCollection services, PlatformContext context)
    {
        services.AddDbContext<ManagementDb>(options => options.UseModuleSqlite(context.Data, ModuleName));
        services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddScoped<AccountService>();
        services.AddScoped<IUserDirectory>(sp => sp.GetRequiredService<AccountService>());
        services.AddScoped<ISyncContributor>(sp => sp.GetRequiredService<AccountService>());

        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options => Session.Configure(options, context));

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            // Note blocked sign-ins for Management → Anmeldeversuche, and say what's going on.
            options.OnRejected = async (rejected, ct) =>
            {
                if (rejected.HttpContext.Request.Path.StartsWithSegments("/api/auth/login"))
                    await LoginLog.WriteBlockedAsync(rejected.HttpContext, ct);
                await rejected.HttpContext.Response.WriteAsJsonAsync(
                    new ApiError("Zu viele Versuche. Bitte in ein paar Minuten noch einmal."), ct);
            };
            // At most 10 sign-in attempts (or password changes) per IP address (IPv6: per /64) every 5 minutes.
            options.AddPolicy(AuthEndpoints.LoginRateLimitPolicy, http => RateLimitPartition.GetFixedWindowLimiter(
                ClientAddress.LimitKey(http.Connection.RemoteIpAddress),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(5), QueueLimit = 0 }));
        });

        // Where sign-in attempts come from: db-ip.com's free database, kept up to date on the server (about 60 MB a month).
        services.AddSingleton<GeoIp>();
        if (context.Configuration.GetValue("Taskboard:GeoIp:Enabled", !context.Environment.IsDevelopment()))
            services.AddHostedService<GeoIpUpdater>();
    }

    public override void MapEndpoints(RouteGroupBuilder api, RouteGroupBuilder secured)
    {
        api.MapAuthEndpoints();
        secured.MapAccountEndpoints();
        secured.MapAdminEndpoints();
    }

    /// <summary>Accounts carry no change numbers: the list of people is small and always sent complete.</summary>
    public override Task<long> MaxSeqAsync(DbContext db, CancellationToken ct) => Task.FromResult(0L);

    public override async Task InitializeAsync(WebApplication app)
    {
        if (app.Environment.IsDevelopment()) await SeedDevUserAsync(app);
    }

    /// <summary>Development only: creates the admin from appsettings.Development.json when there are no accounts yet.</summary>
    private static async Task SeedDevUserAsync(WebApplication app)
    {
        using var scope = app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ManagementDb>();
        if (await db.Users.AnyAsync()) return;

        var section = app.Configuration.GetSection("Taskboard:DevSeedUser");
        var email = section["Email"];
        var password = section["Password"];
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password)) return;

        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<User>>();
        var user = Accounts.NewUser(email, section["Name"] ?? "Admin");
        user.Role = Roles.Admin;
        user.PasswordHash = hasher.HashPassword(user, password);
        db.Users.Add(user);
        await db.SaveChangesAsync();
        app.Logger.LogInformation("Development user {Email} created (password in appsettings.Development.json).", user.Email);
    }
}

/// <summary>What Management does for the other modules: who exists, and the list of people in the sync.</summary>
internal sealed class AccountService(ManagementDb db) : IUserDirectory, ISyncContributor
{
    public Task<bool> ExistsAsync(Guid userId, CancellationToken ct) => db.Users.AnyAsync(u => u.Id == userId, ct);

    public Task<Guid?> FindByEmailAsync(string email, CancellationToken ct)
    {
        var normalized = email.Trim().ToLowerInvariant();
        return db.Users.Where(u => u.Email == normalized && u.DeletedAt == null).Select(u => (Guid?)u.Id).FirstOrDefaultAsync(ct);
    }

    /// <summary>Always the complete list – deleted accounts included ("Ehemaliger Benutzer"), tasks may still point to them.</summary>
    public async Task ContributeAsync(SyncRequest request, IDictionary<string, object?> response, CancellationToken ct)
    {
        var users = await db.Users.AsNoTracking().OrderBy(u => u.Name).ToListAsync(ct);
        response["users"] = users.Select(u => u.ToDto()).ToList();
    }
}
