#!/usr/bin/env python3
"""Conservative post-merge scope for release-only changes.
Unknown/mixed runtime changes retain the existing integration suite.
Program.cs is exempt only if its diff is EXACTLY the reviewed release wiring.
"""
import argparse
import os
import subprocess

VIDEO_SOURCE_FILES = {
    "platform/src/Platform.Api/VideoConferencing/VideoProviderContracts.cs",
    "platform/src/Platform.Api/VideoConferencing/CallSession.cs",
    "platform/src/Platform.Api/VideoConferencing/CallSessionCoordinator.cs",
    "platform/tests/Platform.Api.IntegrationTests/VideoConferencing/FakeVideoProvider.cs",
    "platform/tests/Platform.Api.IntegrationTests/VideoConferencing/VideoProviderContractTests.cs",
}
VIDEO_CONTRACT_FILES = VIDEO_SOURCE_FILES | {
    "platform/scripts/release-ci-scope.py",
    "platform/scripts/test_release_ci_scope.py",
    ".github/workflows/homework-import-integration.yml",
}

RELEASE_FILES = {
    "platform/Dockerfile",
    "platform/.dockerignore",
    "platform/scripts/release-source-id.sh",
    "platform/scripts/verify-release.py",
    "platform/scripts/test_verify_release.py",
    "platform/scripts/release-runtime-smoke.sh",
    "platform/scripts/release-ci-scope.py",
    "platform/scripts/test_release_ci_scope.py",
    "platform/src/Platform.Api/Observability/ReleaseIdentity.cs",
    "platform/tests/Platform.Api.IntegrationTests/ReleaseIdentityTests.cs",
    "platform/tests/Platform.Api.IntegrationTests/TeacherSessionTests.EndpointInventory.cs",
    ".github/workflows/sa03-release-identity.yml",
    ".github/workflows/sa03-timeweb-release.yml",
    ".github/workflows/homework-import-integration.yml",
}
PROGRAM = "platform/src/Platform.Api/Program.cs"
WIRING = "var releaseIdentity = TestingHosting.Platform.Observability.ReleaseIdentity.Load(\n    Path.Combine(AppContext.BaseDirectory, \"tas-release.json\"));\napp.Use(async (context, next) =>\n{\n    if (releaseIdentity is not null)\n        context.Response.OnStarting(() =>\n        {\n            context.Response.Headers[\"X-TAS-Source\"] = releaseIdentity.SourceId;\n            if (releaseIdentity.Commit is not null)\n                context.Response.Headers[\"X-TAS-Commit\"] = releaseIdentity.Commit;\n            return Task.CompletedTask;\n        });\n    await next(context);\n});\n"
VERSION = "app.MapGet(\"/health/version\", (HttpContext http) =>\n{\n    http.Response.Headers.CacheControl = \"no-store\";\n    return releaseIdentity is null\n        ? Results.Json(new { status = \"unknown\" }, statusCode: 503)\n        : Results.Json(new { schema = 1, commit = releaseIdentity.Commit,\n            sourceId = releaseIdentity.SourceId,\n            status = releaseIdentity.Commit is null ? \"source-only\" : \"commit-declared\" });\n});\n\n"

def classify(paths, before_program=None, after_program=None):
    changed = {p for p in paths if not (p.startswith(".ai/") or p.startswith("docs/") or p == "AGENTS.md")}
    if not changed:
        return "none"
    if changed & VIDEO_SOURCE_FILES and changed <= VIDEO_CONTRACT_FILES:
        return "video"
    if PROGRAM in changed:
        if before_program is None or after_program is None:
            return "full"
        if after_program.count(WIRING) != 1 or after_program.count(VERSION) != 1:
            return "full"
        if after_program.replace(WIRING, "", 1).replace(VERSION, "", 1) != before_program:
            return "full"
        changed.remove(PROGRAM)
    return "release" if changed and changed <= RELEASE_FILES else "full"

def git(*args):
    return subprocess.check_output(["git", *args])

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    args = parser.parse_args()
    try:
        # Never silently skip on an unavailable base (initial/force push).
        git("cat-file", "-e", args.base+"^{commit}")
        git("merge-base", "--is-ancestor", args.base, args.head)
        paths = git("diff", "--name-only", "-z", "--no-renames", args.base, args.head).decode().split("\0")
        paths = [p for p in paths if p]
        before = git("show", args.base+":"+PROGRAM).decode() if PROGRAM in paths else None
        after = git("show", args.head+":"+PROGRAM).decode() if PROGRAM in paths else None
        scope = classify(paths, before, after)
        restore = any(p.startswith("platform/src/Platform.Api/Persistence/Migrations/") or
                      p in {"platform/scripts/isolated-restore-smoke.sh", "platform/test-fixtures/sa01-restore-seed.sql",
                            "platform/test-fixtures/sa01-restore-verify.sql"} for p in paths)
    except (subprocess.CalledProcessError, UnicodeError):
        scope, restore = "full", False
    print("Selected post-merge scope:", scope, "synthetic restore changed:", restore)
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        out.write("scope="+scope+"\nrestore="+str(restore).lower()+"\n")

if __name__ == "__main__":
    main()
