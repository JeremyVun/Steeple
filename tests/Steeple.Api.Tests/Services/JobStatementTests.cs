using System.Text.RegularExpressions;

namespace Steeple.Api.Tests.Services;

public partial class JobStatementTests
{
    [Fact]
    public void The_job_site_holds_the_same_statement_under_the_same_version()
    {
        var questions = File.ReadAllText(Path.Combine(RepositoryRoot(), "src/Steeple.Jobs.Web/src/data/questions.js"));
        var block = StatementBlock().Match(questions);
        Assert.True(block.Success, "questions.js no longer declares `export const STATEMENT = { … };`.");

        var version = Field(block.Value, "version");
        var text = Field(block.Value, "text");

        Assert.Equal((JobStatement.CurrentVersion, JobStatement.Text), (version, text));
    }

    [Fact]
    public void Agreement_is_the_current_version_and_nothing_else()
    {
        Assert.Null(JobStatement.Problem($" {JobStatement.CurrentVersion} ", "Agree."));

        var missing = JobStatement.Problem("  ", "Agree.")!;
        var changed = JobStatement.Problem("2025-01-01", "Agree.")!;

        Assert.Equal((JobPostingErrorCodes.AffirmationRequired, "Agree."), (missing.Code, missing.Detail));
        Assert.Equal(
            (JobPostingErrorCodes.InvalidStatement, "The statement of faith has changed. Reload the page and read it again."),
            (changed.Code, changed.Detail));
        Assert.All([missing, changed], problem => Assert.Equal(JobStatement.CurrentVersion, problem.Extensions!["statementVersion"]));
    }

    /// <summary>A member's value: one quoted string, or quoted strings joined with <c>+</c>.</summary>
    private static string? Field(string block, string name)
    {
        var member = Regex.Match(block, $@"\b{name}:\s*((?:'(?:[^'\\]|\\.)*'\s*\+?\s*)+)");
        return member.Success
            ? string.Concat(Literal().Matches(member.Groups[1].Value).Select(literal => Regex.Unescape(literal.Groups[1].Value)))
            : null;
    }

    [GeneratedRegex(@"export const STATEMENT = \{.*?\};", RegexOptions.Singleline)]
    private static partial Regex StatementBlock();

    [GeneratedRegex(@"'((?:[^'\\]|\\.)*)'")]
    private static partial Regex Literal();

    private static string RepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "Steeple.slnx")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("Steeple.slnx was not found above the test binaries.");
    }
}
