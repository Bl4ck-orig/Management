using Management.Module.Data;
using Platform;

namespace Management.Module.Api;

/// <summary>A person as every app sees them (e.g. "Zuständig" in the Taskboard).</summary>
public sealed record UserDto(Guid Id, string Name, string Initials, bool Disabled);

/// <param name="Role">"admin" or "member".</param>
/// <param name="MustChangePassword">Signed in with a start password: the apps first ask for a new one.</param>
public sealed record MeDto(Guid Id, string Name, string Email, string Initials, string Role, bool MustChangePassword);

/// <summary>An account as Management shows it.</summary>
public sealed record AdminUserDto(
    Guid Id,
    string Name,
    string Email,
    string Initials,
    string Role,
    bool Disabled,
    bool MustChangePassword,
    DateTime CreatedAt,
    DateTime? LastLoginAt);

public sealed record LoginAttemptDto(
    long Id,
    DateTime At,
    string Email,
    Guid? UserId,
    string? UserName,
    LoginResult Result,
    string Ip,
    string UserAgent,
    string Location);

public static class Mapping
{
    public static UserDto ToDto(this User u) => new(u.Id, u.Name, Initials(u.Name), u.IsDisabled);

    public static MeDto ToMeDto(this User u) => new(u.Id, u.Name, u.Email, Initials(u.Name), u.Role, u.MustChangePassword);

    public static AdminUserDto ToAdminDto(this User u) => new(
        u.Id, u.Name, u.Email, Initials(u.Name), u.Role, u.IsDisabled, u.MustChangePassword, Times.Utc(u.CreatedAt), Times.Utc(u.LastLoginAt));

    public static string Initials(string name)
    {
        var parts = name.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length == 0) return "?";
        if (parts.Length == 1) return parts[0][..Math.Min(2, parts[0].Length)].ToUpperInvariant();
        return string.Concat(char.ToUpperInvariant(parts[0][0]), char.ToUpperInvariant(parts[^1][0]));
    }
}
