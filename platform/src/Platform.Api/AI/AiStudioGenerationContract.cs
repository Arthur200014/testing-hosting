using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.AI;

internal sealed record AiStudioEnqueue(int Status, Guid? RequestId, string? Code);
internal sealed record AiStudioStatus(Guid Id, string State, string Title, string Template,
    string TemplateVersion, string Provider, string Model, string InputSha256, string? DocumentSha256,
    JsonElement? Document, DateTimeOffset CreatedAt, DateTimeOffset? CompletedAt, string PromptVersion,
    string PromptSha256, int SchemaVersion, string SchemaSha256,
    [property:JsonIgnore] Guid CreatorMembershipId);

internal static class AiStudioGenerationContract
{
    internal const string Kind="sa12.studio.generate.v1";
    internal const string PromptVersion="studio-template-spec-v1";
    internal const string Generator=StudioGenerationTemplate.Version;
    internal const string Provider=StudioGenerationTemplate.Provider;
    internal const string Model=StudioGenerationTemplate.Model;
    internal const int SchemaVersion=1;
    internal const string SchemaSha256=StudioGenerationTemplate.DocumentSchemaSha256;
    internal const int MaximumInputBytes=StudioGenerationTemplate.MaximumInputBytes;
    internal const int MaximumOutputBytes=72*1024;
    internal const int DailyLimit=10;
    internal const int OutstandingLimit=1;
    internal const int PageSize=20;
    private const string PromptSpec="SA12 studio-template-v1: closed schemaVersion 1 template spec and bounded options; deterministic validated teacher draft candidate only; no student identity, media, code, network, assignment, publication or scores; zero external usage.";
    internal static readonly string PromptSha256=Hash(PromptSpec);
    internal static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive=false, UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,
        AllowDuplicateProperties=false, NumberHandling=JsonNumberHandling.Strict, MaxDepth=24,
        Encoder=System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };
    internal sealed record Input(string Canonical,string Hash,string Title,string Template);

    internal static string Hash(string value)=>Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    internal static Input? Normalize(ReadOnlyMemory<byte> utf8)
    {
        if(!StudioGenerationTemplate.TryNormalizeRequest(utf8,out var canonical,out var digest,out _)||
            canonical is null||digest is null||Encoding.UTF8.GetByteCount(canonical)>MaximumInputBytes||Hash(canonical)!=digest)
            return null;
        using var normalized=JsonDocument.Parse(canonical);
        var root=normalized.RootElement;
        return new(canonical,digest,root.GetProperty("title").GetString()!,root.GetProperty("template").GetString()!);
    }
    internal static Input? ReadStoredInput(string canonical,string hash)
    {
        if(Encoding.UTF8.GetByteCount(canonical)>MaximumInputBytes)return null;
        var work=Normalize(Encoding.UTF8.GetBytes(canonical));
        return work is not null&&work.Canonical==canonical&&work.Hash==hash?work:null;
    }
    internal static bool Identity(string prompt,string promptHash,string generator,string provider,string model,int schema,string schemaHash)=>
        prompt==PromptVersion&&promptHash==PromptSha256&&generator==Generator&&provider==Provider&&model==Model&&
        schema==SchemaVersion&&schemaHash==SchemaSha256;

    // Independent validation checks the actual returned document, not just the
    // claimed digest. A local deterministic artifact must also reproduce byte
    // for byte from the pinned input/version. Future external providers require
    // a separate validation+usage policy, never a configurable bypass here.
    internal static string? VerifiedDocument(Input input,StudioGeneratedCandidate? candidate)
    {
        if(candidate is null||candidate.TemplateVersion!=Generator||candidate.Provider!=Provider||candidate.Model!=Model||
            candidate.InputSha256!=input.Hash||candidate.Document.ValueKind!=JsonValueKind.Object)return null;
        var spec=Encoding.UTF8.GetBytes(input.Canonical);
        if(StudioGenerationTemplate.ValidateCandidate(spec,candidate.Document) is not null)return null;
        var canonical=StudioDocument.CanonicalJson(candidate.Document);
        if(Encoding.UTF8.GetByteCount(canonical)>65536||Hash(canonical)!=candidate.DocumentSha256||
            !StudioGenerationTemplate.TryGenerate(spec,out var expected,out _)||expected is null||
            expected.DocumentSha256!=candidate.DocumentSha256||StudioDocument.CanonicalJson(expected.Document)!=canonical)return null;
        return canonical;
    }

    internal static JsonElement? VerifiedStoredDocument(Input input,string? canonical,string? hash)
    {
        if(canonical is null||hash is null||Encoding.UTF8.GetByteCount(canonical)>65536||Hash(canonical)!=hash)return null;
        try
        {
            using var json=JsonDocument.Parse(canonical,new JsonDocumentOptions {MaxDepth=24});
            var candidate=new StudioGeneratedCandidate(json.RootElement,input.Hash,hash,Generator,Provider,Model);
            return VerifiedDocument(input,candidate)==canonical?json.RootElement.Clone():null;
        }
        catch(JsonException){return null;}
        catch(InvalidOperationException){return null;}
    }

    internal static StudioGeneratedCandidate? ReadResult(ReadOnlyMemory<byte> json)
    {
        if(json.Length is <1 or >MaximumOutputBytes)return null;
        try
        {
            using var parsed=JsonDocument.Parse(json,new JsonDocumentOptions {MaxDepth=24});
            var root=parsed.RootElement;
            if(root.ValueKind!=JsonValueKind.Object||root.EnumerateObject().Count()!=6||
                !new[]{"document","inputSha256","documentSha256","templateVersion","provider","model"}.All(p=>root.TryGetProperty(p,out _)))return null;
            return JsonSerializer.Deserialize<StudioGeneratedCandidate>(json.Span,Wire);
        }
        catch(JsonException){return null;}
    }

    // Local child protocol bound is wider than numeric only for a Studio doc.
    internal static async Task<byte[]> ReadBoundedAsync(Stream stream,int maximum,CancellationToken ct)
    {
        if(maximum is <1 or >MaximumOutputBytes)throw new ArgumentOutOfRangeException(nameof(maximum));
        var buffer=new byte[maximum+1];var length=0;
        while(length<buffer.Length)
        {
            var read=await stream.ReadAsync(buffer.AsMemory(length),ct);
            ct.ThrowIfCancellationRequested();
            if(read==0)return buffer[..length];
            length+=read;
        }
        throw new InvalidDataException("Local worker data exceeds bound.");
    }
}
