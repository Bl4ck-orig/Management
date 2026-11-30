using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Management.Module.Auth;
using Management.Module.Data;
using Platform;

namespace Management.Module.Api;

public static class AuthEndpoints
{
    public sealed record LoginRequest(string? Email, string? Password);

    public const string LoginRateLimitPolicy = "login";

    // Verifying against a dummy hash when the e-mail is unknown keeps the response time the same,
    // so the login form doesn't reveal which e-mail addresses exist.
    private static readonly Lazy<string> DummyHash =
        new(() => new PasswordHasher<User>().HashPassword(new User(), Guid.NewGuid().ToString()));

    public static void MapAuthEndpoints(this RouteGroupBuilder api)
    {
        api.MapPost("/auth/login", LoginAsync).AllowAnonymous().RequireRateLimiting(LoginRateLimitPolicy);
        // Cast: with only an HttpContext parameter the method would otherwise bind as a RequestDelegate and its result be dropped.
        api.MapPost("/auth/logout", (Delegate)LogoutAsync).AllowAnonymous();
        api.MapGet("/auth/me", MeAsync).RequireAuthorization();
    }

    private static async Task<IResult> LoginAsync(
        LoginRequest request, ManagementDb db, IPasswordHasher<User> hasher, HttpContext http, CancellationToken ct)
    {
        var email = request.Email?.Trim().ToLowerInvariant() ?? "";
        var password = request.Password ?? "";
        var user = email.Length > 0 ? await db.Users.SingleOrDefaultAsync(u => u.Email == email && u.DeletedAt == null, ct) : null;

        if (user is null || user.IsDisabled)
        {
            hasher.VerifyHashedPassword(new User(), DummyHash.Value, password);
            await LoginLog.WriteAsync(db, http, email, user?.Id, user is null ? LoginResult.UnknownUser : LoginResult.Disabled, ct);
            return InvalidLogin();
        }

        var result = hasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (result == PasswordVerificationResult.Failed)
        {
            await LoginLog.WriteAsync(db, http, email, user.Id, LoginResult.WrongPassword, ct);
            return InvalidLogin();
        }

        if (result == PasswordVerificationResult.SuccessRehashNeeded) user.PasswordHash = hasher.HashPassword(user, password);
        user.LastLoginAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        await LoginLog.WriteAsync(db, http, email, user.Id, LoginResult.Success, ct);

        await http.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            Session.CreatePrincipal(user),
            new AuthenticationProperties { IsPersistent = true, AllowRefresh = true });

        return Results.Ok(user.ToMeDto());
    }

    private static IResult InvalidLogin() =>
        Results.Json(new ApiError("E-Mail oder Passwort ist falsch."), statusCode: StatusCodes.Status401Unauthorized);

    private static async Task<IResult> LogoutAsync(HttpContext http)
    {
        await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Results.NoContent();
    }

    private static async Task<IResult> MeAsync(ClaimsPrincipal principal, ManagementDb db, CancellationToken ct)
    {
        var userId = principal.UserId();
        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null, ct);
        return user is null ? Results.Unauthorized() : Results.Ok(user.ToMeDto());
    }
}
