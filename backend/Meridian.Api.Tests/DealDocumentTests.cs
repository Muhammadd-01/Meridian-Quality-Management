using System.ComponentModel.DataAnnotations;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using Meridian.Api.Features.Deals;

namespace Meridian.Api.Tests;

public class DealDocumentTests
{
    [Theory]
    [InlineData("Proposal", 40)]
    [InlineData("Closed Lost", 0)]
    public void Only_won_deals_are_forced_to_100_percent(string stage, int probability)
    {
        var deal = new Deal { Name = "ISO rollout", Company = "Acme", Stage = stage, Probability = probability };
        Assert.Empty(Validate(deal));
        Assert.Equal(probability, deal.Probability);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    [InlineData(70)]
    public void A_won_deal_is_always_saved_at_100_percent(int? probability)
    {
        var deal = new Deal { Name = "ISO rollout", Company = "Acme", Stage = "Closed Won", Probability = probability };
        Assert.Empty(Validate(deal));
        Assert.Equal(100, deal.Probability);
    }

    [Fact]
    public void Pdf_doc_and_docx_are_recognised_by_their_content()
    {
        Assert.True(DealDocumentsController.LooksLike("pdf", Encoding.ASCII.GetBytes("%PDF-1.7\n...")));
        Assert.True(DealDocumentsController.LooksLike("doc", [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0x00]));
        Assert.True(DealDocumentsController.LooksLike("docx", Docx(withWordPart: true)));
    }

    [Fact]
    public void A_renamed_file_of_another_type_is_rejected()
    {
        Assert.False(DealDocumentsController.LooksLike("pdf", Encoding.ASCII.GetBytes("MZ\x90\0 not a pdf")));
        Assert.False(DealDocumentsController.LooksLike("doc", Encoding.ASCII.GetBytes("%PDF-1.7")));
        Assert.False(DealDocumentsController.LooksLike("docx", Docx(withWordPart: false))); // a zip, but not a Word file
        Assert.False(DealDocumentsController.LooksLike("docx", Encoding.ASCII.GetBytes("PK broken")));
        Assert.False(DealDocumentsController.LooksLike("exe", Encoding.ASCII.GetBytes("%PDF-1.7")));
    }

    [Theory]
    [InlineData("Proposal v2.pdf", "pdf", "Proposal v2.pdf")]
    [InlineData(@"C:\fakepath\Quote.docx", "docx", "Quote.docx")]
    [InlineData("../../etc/PO.pdf", "pdf", "PO.pdf")]
    [InlineData("", "doc", "document.doc")]
    public void File_names_keep_only_the_name(string given, string extension, string expected) =>
        Assert.Equal(expected, DealDocumentsController.CleanName(given, extension));

    [Fact]
    public void Long_file_names_are_shortened_but_keep_their_extension()
    {
        var name = DealDocumentsController.CleanName(new string('a', 300) + ".pdf", "pdf");
        Assert.True(name.Length <= 150);
        Assert.EndsWith(".pdf", name);
    }

    [Fact]
    public void The_saved_document_is_read_from_the_deal()
    {
        var deal = JsonSerializer.Deserialize<Deal>(
            """{"name":"D","company":"Acme","proposalFile":{"path":"deal-1/proposal/a.pdf","name":"Offer.pdf","size":10},"poFile":null,"quotationFile":"oops"}""",
            new JsonSerializerOptions(JsonSerializerDefaults.Web))!;

        Assert.Equal(("deal-1/proposal/a.pdf", "Offer.pdf"), DealDocumentsController.SavedDocument(deal, "proposalFile"));
        Assert.Null(DealDocumentsController.SavedDocument(deal, "poFile"));
        Assert.Null(DealDocumentsController.SavedDocument(deal, "quotationFile"));
        Assert.Null(DealDocumentsController.SavedDocument(deal, "missingFile"));
    }

    private static byte[] Docx(bool withWordPart)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            zip.CreateEntry("[Content_Types].xml");
            if (withWordPart) zip.CreateEntry("word/document.xml");
        }
        return buffer.ToArray();
    }

    private static List<ValidationResult> Validate(object record)
    {
        var results = new List<ValidationResult>();
        Validator.TryValidateObject(record, new ValidationContext(record), results, validateAllProperties: true);
        return results;
    }
}
