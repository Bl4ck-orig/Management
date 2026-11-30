using System.Security.Cryptography;
using Platform;

namespace Management.Module.Data;

public sealed class User
{
    public Guid Id { get; set; }

    /// <summary>Always stored lower-case and trimmed.</summary>
    public string Email { get; set; } = "";

    public string Name { get; set; } = "";
    public string PasswordHash { get; set; } = "";

    /// <summary>Random value embedded in the login cookie. Changing it (password change, disable) logs out all sessions.</summary>
    public string SecurityStamp { get; set; } = "";

    public bool IsDisabled { get; set; }
    public DateTime CreatedAt { get; set; }

    /// <summary><see cref="Roles.Admin"/> may open Management and manage accounts; everyone else is a <see cref="Roles.Member"/>.</summary>
    public string Role { get; set; } = Roles.Member;

    /// <summary>Set with a start password (new account, reset by an admin): nothing else works until the user sets their own.</summary>
    public bool MustChangePassword { get; set; }

    public DateTime? LastLoginAt { get; set; }

    /// <summary>
    /// Deleted in Management: name, e-mail and password are gone ("Ehemaliger Benutzer"), the row stays so that
    /// items created by the person keep a valid reference.
    /// </summary>
    public DateTime? DeletedAt { get; set; }
}

public enum LoginResult
{
    Success,
    WrongPassword,
    UnknownUser,
    Disabled,
    /// <summary>Too many attempts from this IP address – rejected before the password was even checked.</summary>
    Blocked,
}

/// <summary>Every sign-in attempt (kept 90 days), shown to admins in Management → Anmeldeversuche.</summary>
public sealed class LoginAttempt
{
    public long Id { get; set; }
    public DateTime At { get; set; }

    /// <summary>What was typed in as e-mail (lower-case), empty if unknown (blocked requests).</summary>
    public string Email { get; set; } = "";

    public Guid? UserId { get; set; }
    public LoginResult Result { get; set; }
    public string Ip { get; set; } = "";
    public string UserAgent { get; set; } = "";

    /// <summary>Where the IP address is, e.g. "Hannover, Niedersachsen, Deutschland" (empty if unknown).</summary>
    public string Location { get; set; } = "";
}

public static class Accounts
{
    public static User NewUser(string email, string name) => new()
    {
        Id = Guid.NewGuid(),
        Email = email.Trim().ToLowerInvariant(),
        Name = name.Trim(),
        SecurityStamp = NewSecurityStamp(),
        CreatedAt = DateTime.UtcNow,
    };

    public static string NewSecurityStamp() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
}
