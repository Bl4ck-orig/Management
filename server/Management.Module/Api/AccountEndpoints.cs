using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Management.Module.Auth;
using Management.Module.Data;
using Platform;

namespace Management.Module.Api;

/// <summary>Your own account: change your password (also the forced change after a start password).</summary>
public static class AccountEndpoints
{
    public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

    public static void MapAccountEndpoints(this RouteGroupBuilder api)
    {
        // Same limit as the login: guessing the current password here is no easier than at the login.
        api.MapPost("/me/password", ChangePasswordAsync).RequireRateLimiting(AuthEndpoints.LoginRateLimitPolicy);
    }

    /// <summary>
    /// Checks the current password, sets the new one and ends every other session (new security stamp).
    /// This device stays signed in with a fresh cookie.
    /// </summary>
    private static async Task<IResult> ChangePasswordAsync(
        ChangePasswordRequest request, ClaimsPrincipal principal, ManagementDb db, IPasswordHasher<User> hasher, HttpContext http, CancellationToken ct)
    {
        var userId = principal.UserId();
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == userId && u.DeletedAt == null, ct);
        if (user is null) return Results.Unauthorized();

        var current = request.CurrentPassword ?? "";
        var next = request.NewPassword ?? "";
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, current) == PasswordVerificationResult.Failed)
            return Validation.Error("Das aktuelle Passwort stimmt nicht.");
        if (!Validation.TryPassword(next, out var error)) return Validation.Error(error);
        if (next == current) return Validation.Error("Das neue Passwort muss sich vom bisherigen unterscheiden.");

        user.PasswordHash = hasher.HashPassword(user, next);
        user.MustChangePassword = false;
        user.SecurityStamp = Accounts.NewSecurityStamp();
        await db.SaveChangesAsync(ct);

        await http.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            Session.CreatePrincipal(user),
            new AuthenticationProperties { IsPersistent = true, AllowRefresh = true });
        return Results.Ok(user.ToMeDto());
    }
}
