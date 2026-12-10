using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Management.Module.Auth;
using Management.Module.Data;
using Platform;

namespace Management.Module.Api;

/// <summary>
/// Management → Konten: create, change, lock and delete accounts, set start passwords, see sign-in attempts.
/// Management → Server: how the nightly backup went.
/// Admins only. Guard rails: there is always at least one active admin, and nobody can lock or delete themselves.
/// Changing someone's role, e-mail, status or password signs them out everywhere (new security stamp).
/// </summary>
public static class AdminEndpoints
{
    public sealed record CreateUserRequest(string? Name, string? Email, string? Role, string? Password);

    public sealed record SetPasswordRequest(string? Password);

    /// <param name="Report">Null where no backup was ever set up.</param>
    public sealed record BackupResponse(BackupReport? Report);

    private const string DeletedName = "Ehemaliger Benutzer";

    public static void MapAdminEndpoints(this RouteGroupBuilder secured)
    {
        var admin = secured.MapGroup("/admin").AddEndpointFilter(OnlyAdmins);
        admin.MapGet("/users", ListUsersAsync);
        admin.MapPost("/users", CreateUserAsync);
        admin.MapPatch("/users/{id:guid}", UpdateUserAsync);
        admin.MapPost("/users/{id:guid}/password", SetPasswordAsync);
        admin.MapDelete("/users/{id:guid}", DeleteUserAsync);
        admin.MapGet("/login-attempts", LoginAttemptsAsync);
        admin.MapGet("/backup", (BackupMonitor backups) => new BackupResponse(backups.Read(DateTime.UtcNow)));
    }

    private static async ValueTask<object?> OnlyAdmins(EndpointFilterInvocationContext context, EndpointFilterDelegate next) =>
        context.HttpContext.UserInfo()?.Role == Roles.Admin
            ? await next(context)
            : Results.Json(new ApiError("Nur für Admins."), statusCode: StatusCodes.Status403Forbidden);

    private static async Task<IResult> ListUsersAsync(ManagementDb db, CancellationToken ct)
    {
        var users = await db.Users.AsNoTracking().Where(u => u.DeletedAt == null).OrderBy(u => u.Name).ToListAsync(ct);
        return Results.Ok(users.Select(u => u.ToAdminDto()));
    }

    /// <summary>New account with a start password; the person has to set their own at the first sign-in.</summary>
    private static async Task<IResult> CreateUserAsync(
        CreateUserRequest request, ManagementDb db, IPasswordHasher<User> hasher, ChangeFeed feed, CancellationToken ct)
    {
        if (!Validation.TryUserName(request.Name, out var name, out var error)) return Validation.Error(error);
        if (!Validation.TryEmail(request.Email, out var email, out error)) return Validation.Error(error);
        var role = request.Role ?? Roles.Member;
        if (!Roles.IsValid(role)) return Validation.Error("Ungültige Rolle.");
        if (!Validation.TryPassword(request.Password, out error)) return Validation.Error(error);

        // Through the change feed: open apps get a nudge and refresh their list of people (e.g. for "Zuständig").
        using var write = await feed.BeginWriteAsync(ct);
        if (await db.Users.AnyAsync(u => u.Email == email, ct)) return Validation.Error($"{email} gibt es schon.");

        var user = Accounts.NewUser(email, name);
        user.Role = role;
        user.MustChangePassword = true;
        user.PasswordHash = hasher.HashPassword(user, request.Password!);
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);
        write.Commit();
        return Results.Ok(user.ToAdminDto());
    }

    /// <summary>Partial update of name, e-mail, role and locked state (only the fields in the body).</summary>
    private static async Task<IResult> UpdateUserAsync(
        Guid id, [FromBody] JsonElement body, ClaimsPrincipal principal, ManagementDb db, ChangeFeed feed, CancellationToken ct)
    {
        if (body.ValueKind != JsonValueKind.Object) return Validation.Error("Ungültige Anfrage.");
        string? name = null, email = null, role = null;
        bool? disabled = null;
        foreach (var field in body.EnumerateObject())
        {
            var value = field.Value;
            switch (field.Name)
            {
                case "name":
                    if (!Validation.TryUserName(value.ValueKind == JsonValueKind.String ? value.GetString() : null, out name, out var nameError))
                        return Validation.Error(nameError);
                    break;
                case "email":
                    if (!Validation.TryEmail(value.ValueKind == JsonValueKind.String ? value.GetString() : null, out email, out var emailError))
                        return Validation.Error(emailError);
                    break;
                case "role":
                    role = value.ValueKind == JsonValueKind.String ? value.GetString() : null;
                    if (!Roles.IsValid(role)) return Validation.Error("Ungültige Rolle.");
                    break;
                case "disabled":
                    if (value.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return Validation.Error("Ungültiger Status.");
                    disabled = value.GetBoolean();
                    break;
            }
        }

        using var write = await feed.BeginWriteAsync(ct);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id && u.DeletedAt == null, ct);
        if (user is null) return Results.NotFound(new ApiError("Benutzer nicht gefunden."));
        var self = user.Id == principal.UserId();

        if (disabled == true && self) return Validation.Error("Du kannst dich nicht selbst deaktivieren.");
        var losesAdmin = user.Role == Roles.Admin && !user.IsDisabled && (role == Roles.Member || disabled == true);
        if (losesAdmin && await OtherActiveAdminsAsync(db, user.Id, ct) == 0)
            return Validation.Error("Es muss immer mindestens einen aktiven Admin geben.");
        if (email is not null && email != user.Email && await db.Users.AnyAsync(u => u.Email == email && u.Id != user.Id, ct))
            return Validation.Error($"{email} gibt es schon.");

        var signOut = (email is not null && email != user.Email) || (role is not null && role != user.Role)
                      || (disabled is not null && disabled != user.IsDisabled);
        if (name is not null) user.Name = name;
        if (email is not null) user.Email = email;
        if (role is not null) user.Role = role;
        if (disabled is not null) user.IsDisabled = disabled.Value;
        if (signOut) user.SecurityStamp = Accounts.NewSecurityStamp();

        await db.SaveChangesAsync(ct);
        write.Commit();
        return Results.Ok(user.ToAdminDto());
    }

    /// <summary>New start password (e.g. forgotten password): signs the person out everywhere; they set their own at the next sign-in.</summary>
    private static async Task<IResult> SetPasswordAsync(
        Guid id, SetPasswordRequest request, ManagementDb db, IPasswordHasher<User> hasher, CancellationToken ct)
    {
        if (!Validation.TryPassword(request.Password, out var error)) return Validation.Error(error);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id && u.DeletedAt == null, ct);
        if (user is null) return Results.NotFound(new ApiError("Benutzer nicht gefunden."));

        user.PasswordHash = hasher.HashPassword(user, request.Password!);
        user.MustChangePassword = true;
        user.SecurityStamp = Accounts.NewSecurityStamp();
        await db.SaveChangesAsync(ct);
        return Results.Ok(user.ToAdminDto());
    }

    /// <summary>
    /// Deletes an account for good: name, e-mail and password go, and every module removes what belongs to the person
    /// (Kalender: private appointments and birthdays; Taskboard: assignments). Items they created stay and show
    /// "Ehemaliger Benutzer". The modules go first: if one fails, the account is still intact and deleting can be retried.
    /// </summary>
    private static async Task<IResult> DeleteUserAsync(
        Guid id, ClaimsPrincipal principal, ManagementDb db, IEnumerable<IUserDeletionParticipant> modules, ChangeFeed feed, CancellationToken ct)
    {
        if (id == principal.UserId()) return Validation.Error("Du kannst dich nicht selbst löschen.");

        using var write = await feed.BeginWriteAsync(ct);
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == id && u.DeletedAt == null, ct);
        if (user is null) return Results.NotFound(new ApiError("Benutzer nicht gefunden."));
        if (user.Role == Roles.Admin && !user.IsDisabled && await OtherActiveAdminsAsync(db, user.Id, ct) == 0)
            return Validation.Error("Es muss immer mindestens einen aktiven Admin geben.");

        foreach (var module in modules) await module.OnUserDeletingAsync(id, write.Seq, ct);

        user.Name = DeletedName;
        user.Email = $"geloescht-{user.Id:N}@invalid";
        user.PasswordHash = "";
        user.SecurityStamp = Accounts.NewSecurityStamp();
        user.IsDisabled = true;
        user.Role = Roles.Member;
        user.MustChangePassword = false;
        user.DeletedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        write.Commit();
        return Results.NoContent();
    }

    /// <summary>Newest first; optionally for one person or only the failed ones.</summary>
    private static async Task<IResult> LoginAttemptsAsync(Guid? userId, bool? failed, int? limit, ManagementDb db, CancellationToken ct)
    {
        var query = db.LoginAttempts.AsNoTracking();
        if (userId is { } user) query = query.Where(a => a.UserId == user);
        if (failed == true) query = query.Where(a => a.Result != LoginResult.Success);
        var attempts = await query.OrderByDescending(a => a.Id).Take(Math.Clamp(limit ?? 200, 1, 1000)).ToListAsync(ct);

        var ids = attempts.Where(a => a.UserId != null).Select(a => a.UserId!.Value).Distinct().ToList();
        var names = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Name, ct);
        return Results.Ok(attempts.Select(a => new LoginAttemptDto(
            a.Id, DateTime.SpecifyKind(a.At, DateTimeKind.Utc), a.Email, a.UserId,
            a.UserId is { } known && names.TryGetValue(known, out var n) ? n : null,
            a.Result, a.Ip, a.UserAgent, a.Location)));
    }

    private static Task<int> OtherActiveAdminsAsync(ManagementDb db, Guid except, CancellationToken ct) =>
        db.Users.CountAsync(u => u.Role == Roles.Admin && !u.IsDisabled && u.DeletedAt == null && u.Id != except, ct);
}
