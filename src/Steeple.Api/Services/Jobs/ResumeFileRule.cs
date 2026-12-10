using System.IO.Compression;
using System.Text;

namespace Steeple.Api.Services.Jobs;

/// <summary>The kinds of résumé the job board takes.</summary>
public enum ResumeKind
{
    Pdf,
    Docx,
    Doc,
}

/// <summary>A résumé that passed <see cref="ResumeFileRule"/>: what its bytes are, and a name safe to store and send back.</summary>
public sealed record AcceptedResume(ResumeKind Kind, string ContentType, string FileName);

/// <summary>Why <see cref="ResumeFileRule"/> refused a file.</summary>
public enum ResumeProblem
{
    Empty,
    TooLarge,
    Unsupported,
}

/// <summary>
/// What a résumé must be (docs/contracts/jobs.md): at most 5 MB, and a PDF or a Word document by
/// its own bytes. The name and the type the browser claimed decide nothing, because both are
/// whatever the sender typed, and the type stored here is the one a download is later served as.
/// </summary>
public static class ResumeFileRule
{
    public const int MaxBytes = 5 * 1024 * 1024;

    /// <summary>The longest name stored (<c>job_applications.ResumeFileName</c>).</summary>
    public const int MaxFileNameLength = 200;

    public const string PdfContentType = "application/pdf";
    public const string DocxContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    public const string DocContentType = "application/msword";

    private const string FallbackBaseName = "resume";

    private static readonly byte[] PdfSignature = "%PDF-"u8.ToArray();
    private static readonly byte[] ZipSignature = [0x50, 0x4B, 0x03, 0x04];
    private static readonly byte[] CompoundFileSignature = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

    // Every Word 97-2003 document names its main stream this, in UTF-16; a spreadsheet or installer does not.
    private static readonly byte[] WordStreamName = Encoding.Unicode.GetBytes("WordDocument");

    private static readonly string[] KnownExtensions = [".pdf", ".docx", ".doc"];

    public static (AcceptedResume? Resume, ResumeProblem? Problem) Check(byte[] bytes, string? claimedFileName)
    {
        if (bytes.Length == 0)
        {
            return (null, ResumeProblem.Empty);
        }

        if (bytes.Length > MaxBytes)
        {
            return (null, ResumeProblem.TooLarge);
        }

        if (Sniff(bytes) is not { } kind)
        {
            return (null, ResumeProblem.Unsupported);
        }

        var (contentType, extension) = kind switch
        {
            ResumeKind.Pdf => (PdfContentType, ".pdf"),
            ResumeKind.Docx => (DocxContentType, ".docx"),
            _ => (DocContentType, ".doc"),
        };
        return (new AcceptedResume(kind, contentType, SafeFileName(claimedFileName, extension)), null);
    }

    /// <summary>Whether a download of this stored type may open on the page; Word files are always saved instead.</summary>
    public static bool OpensInline(string contentType) => contentType == PdfContentType;

    private static ResumeKind? Sniff(byte[] bytes)
    {
        if (bytes.AsSpan().StartsWith(PdfSignature))
        {
            return ResumeKind.Pdf;
        }

        if (bytes.AsSpan().StartsWith(ZipSignature))
        {
            return IsWordPackage(bytes) ? ResumeKind.Docx : null;
        }

        if (bytes.AsSpan().StartsWith(CompoundFileSignature))
        {
            return bytes.AsSpan().IndexOf(WordStreamName) >= 0 ? ResumeKind.Doc : null;
        }

        return null;
    }

    // A zip is also a spreadsheet, a slide deck, a jar or an archive of anything; only these two entries make it a Word document.
    private static bool IsWordPackage(byte[] bytes)
    {
        try
        {
            using var archive = new ZipArchive(new MemoryStream(bytes, writable: false), ZipArchiveMode.Read);
            var names = archive.Entries.Select(entry => entry.FullName).ToHashSet(StringComparer.Ordinal);
            return names.Contains("[Content_Types].xml") && names.Contains("word/document.xml");
        }
        catch (InvalidDataException)
        {
            return false;
        }
    }

    /// <summary>
    /// The name the sender's file had, without any folder, without characters a header or a file
    /// system treats specially, and ending in the extension of what the file really is.
    /// </summary>
    private static string SafeFileName(string? claimed, string extension)
    {
        // HTML's multipart/form-data encoding sends a name's ", CR and LF as %22, %0D and %0A.
        var name = (claimed ?? "")
            .Replace("%22", "\"", StringComparison.OrdinalIgnoreCase)
            .Replace("%0D", "\r", StringComparison.OrdinalIgnoreCase)
            .Replace("%0A", "\n", StringComparison.OrdinalIgnoreCase);
        name = name[(name.LastIndexOfAny(['/', '\\']) + 1)..];

        var kept = new StringBuilder(name.Length);
        foreach (var character in name)
        {
            if (char.IsControl(character) || character is '"' or ':' or '*' or '?' or '<' or '>' or '|' or ';' or '%')
            {
                continue;
            }

            kept.Append(char.IsWhiteSpace(character) ? ' ' : character);
        }

        var baseName = string.Join(' ', kept.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
        if (KnownExtensions.FirstOrDefault(known => baseName.EndsWith(known, StringComparison.OrdinalIgnoreCase)) is { } claimedExtension)
        {
            baseName = baseName[..^claimedExtension.Length];
        }

        baseName = baseName.Trim(' ', '.');
        if (baseName.Length == 0)
        {
            baseName = FallbackBaseName;
        }

        var room = MaxFileNameLength - extension.Length;
        if (baseName.Length > room)
        {
            // Not through the middle of a character that takes two.
            var cut = char.IsHighSurrogate(baseName[room - 1]) ? room - 1 : room;
            baseName = baseName[..cut].TrimEnd(' ', '.');
        }

        return baseName + extension;
    }
}
