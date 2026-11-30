using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Management.Module.Auth;
using Management.Module.Data;
using Platform;

namespace Management.Module.Cli;

/// <summary>
/// User management from the command line (there is deliberately no public sign-up):
/// <code>
/// dotnet run -- user add mail@example.com "Vorname Nachname"
/// dotnet run -- user passwd mail@example.com
/// dotnet run -- user list
/// dotnet run -- user disable mail@example.com
/// dotnet run -- user enable mail@example.com
/// dotnet run -- user email alt@example.com neu@example.com
/// dotnet run -- user rename mail@example.com "Neuer Name"
/// dotnet run -- user role mail@example.com admin
/// </code>
/// The password is asked for interactively; pass <c>--password &lt;value&gt;</c> for scripts.
/// </summary>
public static class UserCommands
{
    private const string Usage = """
        Benutzerverwaltung:
          user add <email> <name>      Neuen Benutzer anlegen
          user passwd <email>          Passwort ändern (meldet alle Geräte ab)
          user list                    Alle Benutzer anzeigen
          user disable <email>         Benutzer sperren (meldet alle Geräte ab)
          user enable <email>          Benutzer entsperren
          user setup <email>           Konto übernehmen: E-Mail, Name und Passwort neu setzen
          user email <alt> <neu>       Login-E-Mail ändern
          user rename <email> <name>   Anzeigenamen ändern
          user role <email> <rolle>    Rolle setzen: admin oder member (Management nur für admin)
        Option: --password <passwort>  statt interaktiver Eingabe
        """;

    public static async Task<int> RunAsync(string[] args, IServiceProvider services)
    {
        var (positional, password) = Parse(args);
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ManagementDb>();
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<User>>();

        switch (positional.ElementAtOrDefault(0))
        {
            case "add" when positional.Count >= 3:
            {
                var email = positional[1].Trim().ToLowerInvariant();
                var name = string.Join(' ', positional.Skip(2));
                if (!email.Contains('@') || email.Length > Limits.Email) return Fail("Ungültige E-Mail-Adresse.");
                if (name.Length is 0 or > Limits.UserName) return Fail("Ungültiger Name.");
                if (await db.Users.AnyAsync(u => u.Email == email)) return Fail($"{email} existiert bereits.");

                password ??= PromptNewPassword();
                if (password is null) return 1;
                if (password.Length < Limits.PasswordMinLength) return Fail($"Passwort muss mindestens {Limits.PasswordMinLength} Zeichen haben.");

                var user = Accounts.NewUser(email, name);
                user.PasswordHash = hasher.HashPassword(user, password);
                // The very first account (or the first one while no admin is left) runs Management.
                if (!await db.Users.AnyAsync(u => u.Role == Roles.Admin && !u.IsDisabled && u.DeletedAt == null)) user.Role = Roles.Admin;
                db.Users.Add(user);
                await db.SaveChangesAsync();
                Console.WriteLine($"Benutzer {user.Email} ({user.Name}, {user.Role}) angelegt.");
                return 0;
            }
            case "passwd" when positional.Count >= 2:
            {
                var user = await FindAsync(db, positional[1]);
                if (user is null) return Fail("Benutzer nicht gefunden.");
                password ??= PromptNewPassword();
                if (password is null) return 1;
                if (password.Length < Limits.PasswordMinLength) return Fail($"Passwort muss mindestens {Limits.PasswordMinLength} Zeichen haben.");

                user.PasswordHash = hasher.HashPassword(user, password);
                user.SecurityStamp = Accounts.NewSecurityStamp();
                user.MustChangePassword = false;
                await db.SaveChangesAsync();
                Console.WriteLine($"Passwort für {user.Email} geändert. Alle Geräte wurden abgemeldet.");
                return 0;
            }
            case "list":
            {
                var users = await db.Users.AsNoTracking().Where(u => u.DeletedAt == null).OrderBy(u => u.Email).ToListAsync();
                if (users.Count == 0) Console.WriteLine("Noch keine Benutzer.");
                foreach (var u in users)
                    Console.WriteLine($"{u.Email,-40} {u.Name,-30} {u.Role,-7} {(u.IsDisabled ? "gesperrt" : "aktiv")}");
                return 0;
            }
            case "setup" when positional.Count >= 2:
            {
                // Guided: take over an existing account (e.g. the one moved over from development).
                var user = await FindAsync(db, positional[1]);
                if (user is null) return Fail("Benutzer nicht gefunden.");
                Console.Write($"Login-E-Mail [{user.Email}]: ");
                var email = (Console.ReadLine() ?? "").Trim().ToLowerInvariant();
                if (email.Length == 0) email = user.Email;
                if (!email.Contains('@') || email.Length > Limits.Email) return Fail("Ungültige E-Mail-Adresse.");
                if (await db.Users.AnyAsync(u => u.Email == email && u.Id != user.Id)) return Fail($"{email} existiert bereits.");
                Console.Write($"Name [{user.Name}]: ");
                var name = (Console.ReadLine() ?? "").Trim();
                if (name.Length == 0) name = user.Name;
                if (name.Length > Limits.UserName) return Fail("Name ist zu lang.");

                password ??= PromptNewPassword();
                if (password is null) return 1;
                if (password.Length < Limits.PasswordMinLength) return Fail($"Passwort muss mindestens {Limits.PasswordMinLength} Zeichen haben.");

                user.Email = email;
                user.Name = name;
                user.PasswordHash = hasher.HashPassword(user, password);
                user.SecurityStamp = Accounts.NewSecurityStamp();
                user.IsDisabled = false;
                await db.SaveChangesAsync();
                Console.WriteLine($"Fertig. Anmelden mit {email}.");
                return 0;
            }
            case "email" when positional.Count >= 3:
            {
                var user = await FindAsync(db, positional[1]);
                if (user is null) return Fail("Benutzer nicht gefunden.");
                var email = positional[2].Trim().ToLowerInvariant();
                if (!email.Contains('@') || email.Length > Limits.Email) return Fail("Ungültige E-Mail-Adresse.");
                if (await db.Users.AnyAsync(u => u.Email == email && u.Id != user.Id)) return Fail($"{email} existiert bereits.");
                user.Email = email;
                await db.SaveChangesAsync();
                Console.WriteLine($"Login-E-Mail ist jetzt {email}.");
                return 0;
            }
            case "rename" when positional.Count >= 3:
            {
                var user = await FindAsync(db, positional[1]);
                if (user is null) return Fail("Benutzer nicht gefunden.");
                var name = string.Join(' ', positional.Skip(2)).Trim();
                if (name.Length is 0 or > Limits.UserName) return Fail("Ungültiger Name.");
                user.Name = name;
                await db.SaveChangesAsync();
                Console.WriteLine($"{user.Email} heißt jetzt {name}.");
                return 0;
            }
            case "role" when positional.Count >= 3:
            {
                var user = await FindAsync(db, positional[1]);
                if (user is null) return Fail("Benutzer nicht gefunden.");
                var role = positional[2].Trim().ToLowerInvariant();
                if (!Roles.IsValid(role)) return Fail("Rolle muss admin oder member sein.");
                user.Role = role;
                user.SecurityStamp = Accounts.NewSecurityStamp();
                await db.SaveChangesAsync();
                Console.WriteLine($"{user.Email} ist jetzt {role}. Alle Geräte wurden abgemeldet.");
                return 0;
            }
            case "disable" or "enable" when positional.Count >= 2:
            {
                var user = await FindAsync(db, positional[1]);
                if (user is null) return Fail("Benutzer nicht gefunden.");
                user.IsDisabled = positional[0] == "disable";
                user.SecurityStamp = Accounts.NewSecurityStamp();
                await db.SaveChangesAsync();
                Console.WriteLine($"{user.Email} ist jetzt {(user.IsDisabled ? "gesperrt" : "aktiv")}.");
                return 0;
            }
            default:
                Console.WriteLine(Usage);
                return 1;
        }
    }

    private static Task<User?> FindAsync(ManagementDb db, string email)
    {
        var normalized = email.Trim().ToLowerInvariant();
        return db.Users.SingleOrDefaultAsync(u => u.Email == normalized);
    }

    private static (List<string> Positional, string? Password) Parse(string[] args)
    {
        var positional = new List<string>();
        string? password = null;
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--password" && i + 1 < args.Length) password = args[++i];
            else positional.Add(args[i]);
        }
        return (positional, password);
    }

    private static string? PromptNewPassword()
    {
        var first = ReadSecret("Passwort: ");
        var second = ReadSecret("Passwort wiederholen: ");
        if (first == second) return first;
        Console.Error.WriteLine("Die Passwörter stimmen nicht überein.");
        return null;
    }

    private static string ReadSecret(string prompt)
    {
        Console.Write(prompt);
        if (Console.IsInputRedirected) return Console.ReadLine() ?? "";

        var buffer = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter) break;
            if (key.Key == ConsoleKey.Backspace) { if (buffer.Length > 0) buffer.Length--; continue; }
            if (!char.IsControl(key.KeyChar)) buffer.Append(key.KeyChar);
        }
        Console.WriteLine();
        return buffer.ToString();
    }

    private static int Fail(string message)
    {
        Console.Error.WriteLine(message);
        return 1;
    }
}
