using System.IO.Compression;
using System.Text;

namespace Steeple.Api.Tests.Services;

public class ResumeFileRuleTests
{
    [Theory]
    [InlineData("sample.pdf", ResumeKind.Pdf, "application/pdf", "sample.pdf")]
    [InlineData("sample.docx", ResumeKind.Docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "sample.docx")]
    [InlineData("sample.doc", ResumeKind.Doc, "application/msword", "sample.doc")]
    public void RealFile_IsAccepted_WithTheTypeItsBytesSay(string file, ResumeKind kind, string contentType, string storedName)
    {
        var (resume, problem) = ResumeFileRule.Check(Fixture(file), file);

        Assert.Null(problem);
        Assert.Equal(new AcceptedResume(kind, contentType, storedName), resume);
    }

    [Fact]
    public void PictureRenamedToPdf_IsRefused_WhateverItsNameClaims()
    {
        var (resume, problem) = ResumeFileRule.Check(Fixture("picture.png"), "resume.pdf");

        Assert.Null(resume);
        Assert.Equal(ResumeProblem.Unsupported, problem);
    }

    [Fact]
    public void EmptyFile_IsRefused()
    {
        var (resume, problem) = ResumeFileRule.Check([], "resume.pdf");

        Assert.Null(resume);
        Assert.Equal(ResumeProblem.Empty, problem);
    }

    [Fact]
    public void FileOfExactlyFiveMegabytes_IsAccepted_AndOneByteMoreIsRefused()
    {
        var atLimit = PdfOfLength(ResumeFileRule.MaxBytes);
        var over = PdfOfLength(ResumeFileRule.MaxBytes + 1);

        Assert.Equal(5 * 1024 * 1024, atLimit.Length);
        Assert.Null(ResumeFileRule.Check(atLimit, "cv.pdf").Problem);
        Assert.Equal(ResumeProblem.TooLarge, ResumeFileRule.Check(over, "cv.pdf").Problem);
    }

    [Fact]
    public void PdfSignatureThatIsNotAtTheStart_IsRefused()
    {
        var bytes = Encoding.ASCII.GetBytes("<html>%PDF-1.4</html>");

        Assert.Equal(ResumeProblem.Unsupported, ResumeFileRule.Check(bytes, "cv.pdf").Problem);
    }

    [Theory]
    [InlineData("[Content_Types].xml", "xl/workbook.xml")]
    [InlineData("word/document.xml", "readme.txt")]
    [InlineData("[Content_Types].xml", "word/styles.xml")]
    public void ZipWithoutBothWordEntries_IsRefused(string first, string second)
    {
        var (resume, problem) = ResumeFileRule.Check(Zip(first, second), "cv.docx");

        Assert.Null(resume);
        Assert.Equal(ResumeProblem.Unsupported, problem);
    }

    [Fact]
    public void ZipSignatureWithNoArchiveBehindIt_IsRefused()
    {
        byte[] bytes = [0x50, 0x4B, 0x03, 0x04, .. new byte[200]];

        Assert.Equal(ResumeProblem.Unsupported, ResumeFileRule.Check(bytes, "cv.docx").Problem);
    }

    [Fact]
    public void OfficeCompoundFileThatIsNotAWordDocument_IsRefused()
    {
        // The header every .doc, .xls and .msi shares, with a spreadsheet's stream name in place of Word's.
        byte[] bytes =
        [
            0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, .. new byte[504], .. Encoding.Unicode.GetBytes("Workbook"),
            .. new byte[512],
        ];

        Assert.Equal(ResumeProblem.Unsupported, ResumeFileRule.Check(bytes, "cv.doc").Problem);
    }

    [Fact]
    public void TheStoredType_FollowsTheBytes_NotTheNameOrItsExtension()
    {
        var (resume, _) = ResumeFileRule.Check(Fixture("sample.pdf"), "My CV.docx");

        Assert.Equal(("application/pdf", "My CV.pdf"), (resume!.ContentType, resume.FileName));
    }

    [Theory]
    [InlineData(@"C:\Users\ruth\Documents\Ruth CV.pdf", "Ruth CV.pdf")]
    [InlineData("../../etc/passwd", "passwd.pdf")]
    [InlineData("cv\r\nSet-Cookie: a=b.pdf", "cvSet-Cookie a=b.pdf")]
    [InlineData("\"quoted\";name*=x%0A.pdf", "quotedname=x.pdf")]
    [InlineData("Rüth %22CV%22 %0d%0AX-Evil 1 a.pdf", "Rüth CV X-Evil 1 a.pdf")]
    [InlineData("100% done.pdf", "100 done.pdf")]
    [InlineData("  spaced   out  .PDF", "spaced out.pdf")]
    [InlineData("résumé — Ruth.pdf", "résumé — Ruth.pdf")]
    [InlineData(".pdf", "resume.pdf")]
    [InlineData("...", "resume.pdf")]
    [InlineData(null, "resume.pdf")]
    public void TheStoredName_KeepsNoFolderAndNoHeaderCharacters(string? claimed, string stored)
    {
        var (resume, _) = ResumeFileRule.Check(Fixture("sample.pdf"), claimed);

        Assert.Equal(stored, resume!.FileName);
    }

    [Fact]
    public void TheStoredName_FitsItsColumn_AndStillEndsInTheExtension()
    {
        var (resume, _) = ResumeFileRule.Check(Fixture("sample.docx"), new string('a', 400) + ".docx");

        Assert.Equal(ResumeFileRule.MaxFileNameLength, resume!.FileName.Length);
        Assert.EndsWith("a.docx", resume.FileName);
    }

    [Theory]
    [InlineData(ResumeFileRule.PdfContentType, true)]
    [InlineData(ResumeFileRule.DocxContentType, false)]
    [InlineData(ResumeFileRule.DocContentType, false)]
    [InlineData("text/html", false)]
    public void OnlyAPdf_MayOpenOnThePage(string contentType, bool inline)
    {
        Assert.Equal(inline, ResumeFileRule.OpensInline(contentType));
    }

    internal static byte[] Fixture(string name) =>
        File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", "resumes", name));

    private static byte[] PdfOfLength(int length)
    {
        var bytes = new byte[length];
        "%PDF-1.4\n"u8.CopyTo(bytes);
        return bytes;
    }

    private static byte[] Zip(params string[] entries)
    {
        using var buffer = new MemoryStream();
        using (var archive = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var entry in entries)
            {
                using var writer = new StreamWriter(archive.CreateEntry(entry).Open());
                writer.Write("<x/>");
            }
        }

        return buffer.ToArray();
    }
}
