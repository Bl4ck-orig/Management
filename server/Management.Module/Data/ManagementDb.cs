using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Platform;

namespace Management.Module.Data;

/// <summary>Management's tables in the shared database: accounts and sign-in attempts.</summary>
public sealed class ManagementDb(DbContextOptions<ManagementDb> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<LoginAttempt> LoginAttempts => Set<LoginAttempt>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<User>(e =>
        {
            e.Property(u => u.Email).HasMaxLength(Limits.Email);
            e.HasIndex(u => u.Email).IsUnique();
            e.Property(u => u.Name).HasMaxLength(Limits.UserName);
            e.Property(u => u.SecurityStamp).HasMaxLength(64);
            e.Property(u => u.Role).HasMaxLength(16);
        });

        model.Entity<LoginAttempt>(e =>
        {
            e.Property(a => a.Email).HasMaxLength(Limits.Email);
            e.Property(a => a.Result).HasConversion<string>().HasMaxLength(16);
            e.Property(a => a.Ip).HasMaxLength(64);
            e.Property(a => a.UserAgent).HasMaxLength(Limits.UserAgent);
            e.Property(a => a.Location).HasMaxLength(Limits.Location);
            e.HasIndex(a => a.At);
            e.HasIndex(a => a.UserId);
        });
    }
}

/// <summary>For "dotnet ef migrations add" (the database path doesn't matter there).</summary>
public sealed class ManagementDbFactory : IDesignTimeDbContextFactory<ManagementDb>
{
    public ManagementDb CreateDbContext(string[] args)
    {
        var options = new DbContextOptionsBuilder<ManagementDb>();
        options.UseModuleSqlite(new DataDirectory("."), ManagementModule.ModuleName);
        return new ManagementDb(options.Options);
    }
}
