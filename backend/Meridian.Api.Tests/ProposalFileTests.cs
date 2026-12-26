using System.IO.Compression;
using System.Text;
using Meridian.Api.Features.Records;

namespace Meridian.Api.Tests;

public class ProposalFileTests
{
    [Fact]
    public void Only_a_file_inside_the_proposals_own_folder_can_be_deleted()
    {
        Assert.True(ProposalFilesController.IsOwnPath("prop-1", "prop-1/20261226-ab12cd34.pdf"));
        Assert.False(ProposalFilesController.IsOwnPath("prop-1", "prop-2/20261226-ab12cd34.pdf"));
        Assert.False(ProposalFilesController.IsOwnPath("prop-1", "prop-1/../prop-2/file.pdf"));
        Assert.False(ProposalFilesController.IsOwnPath("prop-1", "prop-1/sub/file.pdf"));
        Assert.False(ProposalFilesController.IsOwnPath("prop-1", null));
        Assert.False(ProposalFilesController.IsOwnPath("prop-1", "prop-10/file.pdf"));
    }

    [Fact]
    public void PowerPoint_and_Excel_files_are_checked_by_their_content()
    {
        Assert.True(ProposalFilesController.LooksLike("pptx", Zip("ppt/presentation.xml")));
        Assert.True(ProposalFilesController.LooksLike("xlsx", Zip("xl/workbook.xml")));
        Assert.False(ProposalFilesController.LooksLike("pptx", Zip("word/document.xml")));
        Assert.False(ProposalFilesController.LooksLike("xlsx", Encoding.ASCII.GetBytes("%PDF-1.7 not a workbook")));
        Assert.True(ProposalFilesController.LooksLike("pdf", Encoding.ASCII.GetBytes("%PDF-1.7 ...")));
    }

    private static byte[] Zip(string entry)
    {
        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            using var writer = new StreamWriter(zip.CreateEntry(entry).Open());
            writer.Write("<x/>");
        }
        return buffer.ToArray();
    }
}
