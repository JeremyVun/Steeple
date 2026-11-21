namespace Steeple.Api.Tests.Services;

public class HtmlBlocksTests
{
    [Fact]
    public void Markup_BecomesBlocksOfPlainText_InPageOrder()
    {
        var blocks = HtmlBlocks.Read(
            "<h2>About&nbsp;us</h2><p>We are   a <em>small</em>\n church.</p><ul><li>One</li><li>Two &amp; three</li></ul>"
            + "<p><strong>Benefits</strong></p><div>Health cover<br>Pension</div><p>To apply:</p>");

        Assert.Equal(
            [
                new HtmlBlock(HtmlBlockKind.Heading, "About us", 2),
                new HtmlBlock(HtmlBlockKind.Paragraph, "We are a small church."),
                new HtmlBlock(HtmlBlockKind.ListItem, "One"),
                new HtmlBlock(HtmlBlockKind.ListItem, "Two & three"),
                new HtmlBlock(HtmlBlockKind.Heading, "Benefits", HtmlBlocks.BoldRank),
                new HtmlBlock(HtmlBlockKind.Paragraph, "Health cover"),
                new HtmlBlock(HtmlBlockKind.Paragraph, "Pension"),
                new HtmlBlock(HtmlBlockKind.Heading, "To apply:", HtmlBlocks.ColonRank),
            ],
            blocks);
    }

    [Fact]
    public void ParagraphThatIsOnlyPartlyBold_IsNotAHeading()
    {
        var blocks = HtmlBlocks.Read("<p><strong>Hours:</strong> 20 a week</p><p><b>Salary</b>&nbsp;</p>");

        Assert.Equal(
            [new HtmlBlock(HtmlBlockKind.Paragraph, "Hours: 20 a week"), new HtmlBlock(HtmlBlockKind.Heading, "Salary", HtmlBlocks.BoldRank)],
            blocks);
    }

    [Theory]
    [InlineData("<script>var a = '<p>no</p>';</script><p>Yes</p>")]
    [InlineData("<style>p { color: red }</style><p>Yes</p>")]
    [InlineData("<!-- <p>no</p> --><p>Yes</p>")]
    [InlineData("<p>Yes</p><script>never closed")]
    [InlineData("<p>Yes</p><img src=x onerror=alert(1)>")]
    [InlineData("<p>Yes</p><unfinished")]
    public void WhatIsNotText_IsDropped(string html)
    {
        Assert.Equal([new HtmlBlock(HtmlBlockKind.Paragraph, "Yes")], HtmlBlocks.Read(html));
    }

    [Fact]
    public void TextWithoutTags_IsReadLineByLine()
    {
        var blocks = HtmlBlocks.Read("First line.\r\n\r\nDuties:\nSecond &amp; last.");

        Assert.Equal(
            [
                new HtmlBlock(HtmlBlockKind.Paragraph, "First line."),
                new HtmlBlock(HtmlBlockKind.Heading, "Duties:", HtmlBlocks.ColonRank),
                new HtmlBlock(HtmlBlockKind.Paragraph, "Second & last."),
            ],
            blocks);
    }

    [Fact]
    public void ToText_PutsABlankLineBetweenBlocks_AndListItemsOnLinesOfTheirOwn()
    {
        var text = HtmlBlocks.ToText(HtmlBlocks.Read("<p>Intro.</p><ul><li>One</li><li>Two</li></ul><p>End.</p>"));

        Assert.Equal("Intro.\n\n- One\n- Two\n\nEnd.", text);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("<p> </p><br>")]
    public void Nothing_GivesNoBlocks(string? html)
    {
        Assert.Empty(HtmlBlocks.Read(html));
    }
}
