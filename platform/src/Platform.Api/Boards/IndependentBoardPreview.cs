using System.Globalization;
using System.Runtime.CompilerServices;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

// Raster provided by the authorized owner from the existing editor after a
// durable replay or edit. This does not read or decrypt the scene journal.
internal static class IndependentBoardPreview
{
    internal const int MaximumBytes = 48 * 1024;
    internal const int MaximumWidth = 320;
    internal const int MaximumHeight = 180;
    private const int NonceBytes = 12;
    private const int TagBytes = 16;
    private const string ImageType = "image/jpeg";

    private sealed record StoredPreview(int Revision, byte[] Image);

    internal static void Map(RouteGroupBuilder routes, byte[] sceneRoot, string schema)
    {
        if (schema is not ("tas_board_pilot" or "tas_board_rt02_test"))
            throw new InvalidOperationException("Unsupported independent board storage.");
        routes.MapGet("/{boardId:guid}/preview", async (Guid boardId, ClaimsPrincipal principal,
            PlatformDbContext db, HttpContext http, CancellationToken ct) =>
        {
            PrivacyHeaders(http);
            if (!IndependentBoardEndpoints.TryScope(principal, out var workspace, out var owner))
                return Results.Unauthorized();
            var preview = await db.Database.SqlQuery<StoredPreview>($"""
                SELECT b."PreviewRevision" AS "Revision", b."PreviewImage" AS "Image"
                FROM platform."IndependentBoards" b
                JOIN platform."Workspaces" w ON w."Id"=b."WorkspaceId" AND w."IsActive"
                WHERE b."WorkspaceId"={workspace} AND b."OwnerId"={owner} AND b."Id"={boardId}
                    AND b."IndividualClassId" IS NULL AND b."GroupClassId" IS NULL AND b."LessonId" IS NULL
                    AND b."PreviewImage" IS NOT NULL AND b."PreviewRevision">=b."SceneRevision"
                """).SingleOrDefaultAsync(ct);
            if (preview is null || preview.Image.Length is < (12 + NonceBytes + TagBytes) or > (MaximumBytes + NonceBytes + TagBytes))
                return Results.NotFound();
            try
            {
                return Results.Bytes(Open(sceneRoot, workspace, owner, boardId, preview.Revision, preview.Image), ImageType);
            }
            catch (CryptographicException)
            {
                // A rotated key or corrupt derivative never interferes with
                // opening the board or reading its underlying scene.
                return Results.NotFound();
            }
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapPut("/{boardId:guid}/preview", async (Guid boardId, int? revision, ClaimsPrincipal principal,
            PlatformDbContext db, IAuthorizationService authorization, HttpContext http, CancellationToken ct) =>
        {
            PrivacyHeaders(http);
            if (!IndependentBoardEndpoints.TryScope(principal, out var workspace, out var owner))
                return Results.Unauthorized();
            if (!await IsPersonal(db, workspace, owner, boardId, ct))
                return Results.NotFound();
            if (revision is null or < 1 or > 10000 ||
                !string.Equals(http.Request.ContentType, ImageType, StringComparison.OrdinalIgnoreCase))
                return Results.BadRequest();
            if (http.Request.ContentLength is > MaximumBytes)
                return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            // Bound even chunked bodies; never read more than the maximum + 1.
            var buffer = new byte[MaximumBytes + 1];
            int length = 0;
            while (length < buffer.Length)
            {
                var count = await http.Request.Body.ReadAsync(buffer.AsMemory(length), ct);
                if (count == 0) break;
                length += count;
            }
            if (length > MaximumBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            var jpeg = buffer.AsSpan(0, length).ToArray();
            if (!IsPreviewImage(jpeg)) return Results.BadRequest();
            var sealedImage = Seal(sceneRoot, workspace, owner, boardId, revision.Value, jpeg);
            var storageWorkspace = workspace.ToString("N");
            var room = "board-" + boardId.ToString("N");

            async Task<IResult> Apply()
            {
                // The schema is a startup-selected, explicitly checked identifier;
                // every runtime value remains a parameter. Match the durable head
                // even for old rows with no SceneRevision metadata yet.
                var update = FormattableStringFactory.Create("""
                    UPDATE platform."IndependentBoards" b
                    SET "PreviewRevision"={3}, "PreviewImage"={4}
                    WHERE b."WorkspaceId"={0} AND b."OwnerId"={1} AND b."Id"={2}
                        AND b."IndividualClassId" IS NULL AND b."GroupClassId" IS NULL AND b."LessonId" IS NULL
                        AND b."SceneRevision"<={3} AND (b."PreviewRevision" IS NULL OR b."PreviewRevision"<={3})
                        AND EXISTS (SELECT 1 FROM platform."Workspaces" w WHERE w."Id"=b."WorkspaceId" AND w."IsActive")
                        AND EXISTS (SELECT 1 FROM SCHEMA.board_heads h
                            WHERE h.workspace={5} AND h.board={6} AND h.revision={3})
                    """.Replace("SCHEMA.", schema + ".", StringComparison.Ordinal),
                    workspace, owner, boardId, revision.Value, sealedImage, storageWorkspace, room);
                var affected = await db.Database.ExecuteSqlInterpolatedAsync(update, ct);
                if (affected == 1) return Results.NoContent();
                return await IsPersonal(db, workspace, owner, boardId, ct) ? Results.Conflict() : Results.NotFound();
            }

            return await db.IsRestrictedTeacherAsync(principal, ct)
                ? await TeacherOperationalMutations.Run(principal, db, authorization, Apply, ct) : await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);
    }

    private static Task<bool> IsPersonal(PlatformDbContext db, Guid workspace, Guid owner, Guid board, CancellationToken ct) =>
        db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."IndependentBoards" b
                JOIN platform."Workspaces" w ON w."Id"=b."WorkspaceId" AND w."IsActive"
                WHERE b."WorkspaceId"={workspace} AND b."OwnerId"={owner} AND b."Id"={board}
                    AND b."IndividualClassId" IS NULL AND b."GroupClassId" IS NULL AND b."LessonId" IS NULL
                ) AS "Value"
            """).SingleAsync(ct);

    private static void PrivacyHeaders(HttpContext http)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers["X-Content-Type-Options"] = "nosniff";
        http.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
    }

    internal static bool IsPreviewImage(byte[] jpeg)
    {
        if (jpeg.Length is < 12 or > MaximumBytes) return false;
        try
        {
            var validated = SignalRLegacyFileValidation.Validate("preview", "preview.jpg", ImageType, jpeg);
            return validated.Width is > 0 and <= MaximumWidth && validated.Height is > 0 and <= MaximumHeight;
        }
        catch (HubException) { return false; }
    }

    private static byte[] Key(byte[] root, Guid workspace, Guid owner, Guid board) =>
        HMACSHA256.HashData(root, Encoding.UTF8.GetBytes($"tas-personal-board-thumbnail:v1\n{workspace:N}\n{owner:N}\n{board:N}"));

    private static byte[] RevisionBytes(int revision) =>
        Encoding.ASCII.GetBytes(revision.ToString(CultureInfo.InvariantCulture));

    private static byte[] Seal(byte[] root, Guid workspace, Guid owner, Guid board, int revision, byte[] jpeg)
    {
        var key = Key(root, workspace, owner, board);
        try
        {
            var image = new byte[NonceBytes + TagBytes + jpeg.Length];
            RandomNumberGenerator.Fill(image.AsSpan(0, NonceBytes));
            using var aes = new AesGcm(key, TagBytes);
            aes.Encrypt(image.AsSpan(0, NonceBytes), jpeg, image.AsSpan(NonceBytes + TagBytes),
                image.AsSpan(NonceBytes, TagBytes), RevisionBytes(revision));
            return image;
        }
        finally { CryptographicOperations.ZeroMemory(key); }
    }

    private static byte[] Open(byte[] root, Guid workspace, Guid owner, Guid board, int revision, byte[] image)
    {
        var key = Key(root, workspace, owner, board);
        try
        {
            var jpeg = new byte[image.Length - NonceBytes - TagBytes];
            using var aes = new AesGcm(key, TagBytes);
            aes.Decrypt(image.AsSpan(0, NonceBytes), image.AsSpan(NonceBytes + TagBytes),
                image.AsSpan(NonceBytes, TagBytes), jpeg, RevisionBytes(revision));
            return jpeg;
        }
        finally { CryptographicOperations.ZeroMemory(key); }
    }
}
