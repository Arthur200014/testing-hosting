#!/usr/bin/env python3
"""Explicit packaged local Studio generation command, no DB/network/student input."""
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile


def require(condition, label):
    if not condition:
        raise AssertionError(label)
    print("PASS", label)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("expected dotnet and worker DLL paths")
    dotnet, dll = sys.argv[1:3]
    dll = str(pathlib.Path(dll).resolve(strict=True))
    env = {k: os.environ[k] for k in ("PATH", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64") if k in os.environ}
    env.update(DOTNET_NOLOGO="1", DOTNET_CLI_TELEMETRY_OPTOUT="1")
    def spec(template, options):
        return {"schemaVersion": 1, "template": template, "title": "Синтетический урок", "options": options}
    with tempfile.TemporaryDirectory(prefix="sa12-worker-") as temp:
        env.update(HOME=temp, TMPDIR=temp)
        def call(value):
            return subprocess.run([dotnet, dll, "--studio-generate-local"], input=value, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, timeout=8, env=env, cwd=temp, check=False)
        def valid(template, options, expected, block_type):
            value = spec(template, options)
            raw = json.dumps(value, ensure_ascii=False).encode()
            result = call(raw)
            require(result.returncode == 0 and not result.stderr and 0 < len(result.stdout) <= 72*1024,
                    f"{template}: bounded typed child output")
            parsed = json.loads(result.stdout)
            require(set(parsed) == {"document", "inputSha256", "documentSha256", "templateVersion", "provider", "model"}
                    and parsed["provider"] == "local-deterministic" and parsed["templateVersion"] == "studio-template-v1"
                    and parsed["model"] == "template-v1" and all(re.fullmatch(r"[0-9a-f]{64}", parsed[key]) for key in ("inputSha256", "documentSha256")),
                    "closed provider/template provenance")
            document = parsed["document"]
            blocks = [b for page in document["pages"] for b in page["blocks"]]
            require(document["schemaVersion"] == 1 and document["title"] == value["title"]
                    and block_type in {b["type"] for b in blocks} and not any(b["type"] == "media" for b in blocks)
                    and [b["rubric"]["correctAnswer"] for b in blocks if b["type"] == "numeric-question"] == expected,
                    "expected geometry/practice/numeric answers")
            return result.stdout
        a = valid("parameter-level", {"levels": [-1, 0, 2]}, [0, 1, 2], "graph")
        b = call(json.dumps(spec("parameter-level", {"levels": [-1, 0, 2]}), ensure_ascii=False, sort_keys=True).encode())
        require(b.returncode == 0 and a == b.stdout, "normalized request produces identical deterministic artifact")
        valid("right-triangle", {"width": 3, "height": 4}, [6], "geometry")
        valid("circle-radius", {"radius": 3}, [6], "geometry")
        valid("cube", {"side": 3}, [27, 54], "geometry-3d")
        valid("cuboid", {"width": 2, "depth": 3, "height": 4}, [24, 52], "geometry-3d")
        valid("square-pyramid", {"side": 4, "height": 6}, [32], "geometry-3d")
        valid("fact-matching", {"intro": "Учебные факты", "pairs": [{"term": "A", "definition": "Первый"}, {"term": "B", "definition": "Второй"}]}, [], "matching")
        for raw in (b"x" * 4097, b"{}", json.dumps(spec("evil", {})).encode(),
                    json.dumps({**spec("cube", {"side": 3}), "providerUrl": "https://example.invalid"}).encode(),
                    json.dumps(spec("cube", {"side": 1000})).encode(),
                    json.dumps({**spec("cube", {"side": 3}), "title": "<script>alert(1)</script>"}).encode(),
                    b'{"schemaVersion":1,"schemaVersion":1,"template":"cube","title":"X","options":{"side":3}}'):
            rejected = call(raw)
            require(rejected.returncode == 64 and not rejected.stdout and not rejected.stderr, "invalid/oversized/untrusted request rejected")
    print("SA12_LOCAL_STUDIO_GENERATION_PASS")


if __name__ == "__main__":
    main()
