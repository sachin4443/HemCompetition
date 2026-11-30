using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HemCompetition.API.Data.Migrations
{
    /// <inheritdoc />
    public partial class WordSourceWord : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "source_word",
                table: "word_bank",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "source_word",
                table: "word_bank");
        }
    }
}
