using System.Buffers.Binary;
using TestingHosting.Platform.Homework;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa11HomeworkAttachmentBinaryTests
{
    private static byte[] Png()=>Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMV0AAAAASUVORK5CYII=");

    [Fact]
    public void StrictBinaryAdmissionAndOpaqueDigest()
    {
        var png=Png();
        Assert.Equal("image/png",HomeworkAttachmentBinary.ContentType("Решение.png","image/png",png));
        Assert.Equal("image/png",HomeworkAttachmentBinary.ContentType("photo.PNG","application/octet-stream",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.png","application/pdf",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.jpg","image/jpeg",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("../photo.png","image/png",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("x\\photo.png","image/png",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo\n.png","image/png",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.svg","image/svg+xml",png));
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.png","image/png",png[..30]));
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.png","image/png",new byte[HomeworkAttachmentBinary.MaxBytes+1]));
        var oversize=png.ToArray();BinaryPrimitives.WriteInt32BigEndian(oversize.AsSpan(16,4),9000);
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.png","image/png",oversize));
        var pixels=png.ToArray();BinaryPrimitives.WriteInt32BigEndian(pixels.AsSpan(16,4),8000);BinaryPrimitives.WriteInt32BigEndian(pixels.AsSpan(20,4),8000);
        Assert.Null(HomeworkAttachmentBinary.ContentType("photo.png","image/png",pixels));
        var digest=HomeworkAttachmentBinary.Digest(png);Assert.True(HomeworkAttachmentBinary.ValidDigest(digest));
        var row=new HomeworkAttachmentObject(Guid.NewGuid(),Guid.NewGuid(),Guid.NewGuid(),"photo.png","image/png",png.Length,digest);
        Assert.True(HomeworkAttachmentBinary.Matches(row,png));
        Assert.False(HomeworkAttachmentBinary.Matches(row with{Sha256=new string('0',64)},png));
        Assert.False(HomeworkAttachmentBinary.Matches(row with{SizeBytes=png.Length+1},png));
        Assert.Equal($"primary/v1/{row.WorkspaceId:N}/homework/{row.AssignmentId:N}/{row.Id:N}",row.ObjectKey);
    }
}
