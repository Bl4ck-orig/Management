using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Management.Module.Data.Migrations
{
    /// <inheritdoc />
    public partial class LoginLocation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Location",
                table: "LoginAttempts",
                type: "TEXT",
                maxLength: 120,
                nullable: false,
                defaultValue: "");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Location",
                table: "LoginAttempts");
        }
    }
}
