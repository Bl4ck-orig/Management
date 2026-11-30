using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.EntityFrameworkCore;
using Management.Module.Data;
using Platform;

namespace Management.Module.Auth;

/// <summary>
/// The login cookie. In production it belongs to the whole domain (Taskboard:CookieDomain = "code-black.net"):
/// signing in once opens Taskboard, Kalender and Management; signing out ends it everywhere.
/// Every request checks the account against the database (still there, not locked, same security stamp).
/// </summary>
public static class Session
{
    public static void Configure(CookieAuthenticationOptions options, PlatformContext context)
    {
        var development = context.Environment.IsDevelopment();
        var domain = context.Configuration["Taskboard:CookieDomain"];

        // "__Secure-" cookies are only accepted over https – not possible on plain http in development.
        options.Cookie.Name = development ? "codeblack.auth" : "__Secure-codeblack.auth";
        if (!string.IsNullOrWhiteSpace(domain)) options.Cookie.Domain = domain;
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.Cookie.SecurePolicy = development ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromDays(30);
        options.SlidingExpiration = true;
        options.Events = new CookieAuthenticationEvents
        {
            // This is an API: answer with status codes instead of redirecting to a login page.
            OnRedirectToLogin = c =>
            {
                c.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            },
            OnRedirectToAccessDenied = c =>
            {
                c.Response.StatusCode = StatusCodes.Status403Forbidden;
                return Task.CompletedTask;
            },
            OnValidatePrincipal = ValidatePrincipalAsync,
        };
    }

    public static ClaimsPrincipal CreatePrincipal(User user) => new(new ClaimsIdentity(
    [
        new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
        new Claim(ClaimTypes.Name, user.Name),
        new Claim(CurrentUser.StampClaim, user.SecurityStamp),
    ], CookieAuthenticationDefaults.AuthenticationScheme));

    /// <summary>
    /// Runs on every authenticated request: the user must still exist, be enabled and have the same
    /// security stamp as when the cookie was issued. Changing a password therefore ends all sessions.
    /// </summary>
    private static async Task ValidatePrincipalAsync(CookieValidatePrincipalContext context)
    {
        var principal = context.Principal;
        var stamp = principal?.FindFirstValue(CurrentUser.StampClaim);
        if (!Guid.TryParse(principal?.FindFirstValue(ClaimTypes.NameIdentifier), out var userId) || stamp is null)
        {
            await RejectAsync(context);
            return;
        }

        var db = context.HttpContext.RequestServices.GetRequiredService<ManagementDb>();
        var user = await db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.SecurityStamp, u.IsDisabled, u.DeletedAt, u.Role, u.MustChangePassword })
            .FirstOrDefaultAsync(context.HttpContext.RequestAborted);

        if (user is null || user.IsDisabled || user.DeletedAt is not null || user.SecurityStamp != stamp)
        {
            await RejectAsync(context);
            return;
        }
        context.HttpContext.SetUserInfo(new CurrentUser.Info(user.Role, user.MustChangePassword));
    }

    private static async Task RejectAsync(CookieValidatePrincipalContext context)
    {
        context.RejectPrincipal();
        await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    }
}
