namespace TestingHosting.Platform.Configuration;

// Existing shared HTTP result mapping; intentionally unchanged by modularization.
internal static class EndpointResults
{
    internal static IResult NativeWrite((int Status, object? Value) result) => result.Status switch
    {
        200 => Results.Ok(result.Value),
        201 => Results.Json(result.Value, statusCode: 201),
        400 => Results.Problem(statusCode: 400, title: result.Value?.ToString()),
        404 => Results.NotFound(),
        409 => Results.Problem(statusCode: 409, title: result.Value?.ToString()),
        401 => Results.Unauthorized(),
        403 => Results.Forbid(),
        _ => throw new InvalidOperationException("Unknown native homework result.")
    };
}
