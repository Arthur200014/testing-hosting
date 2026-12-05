import importlib.util
import pathlib
import unittest
from unittest.mock import patch
import json
p = pathlib.Path(__file__).with_name("verify-release.py")
spec = importlib.util.spec_from_file_location("release_verify", p)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class ReleaseVerificationTests(unittest.TestCase):
    def setUp(self):
        self.commit = "a"*40
        self.source = "b"*64
        self.calls = 0

    def run_probe(self, *, commit="default", changed_path=None, changed_response=None, second_commit=None):
        def fake(origin, path):
            if path == changed_path:
                return changed_response
            if path == "/health/version":
                self.calls += 1
                sha = self.commit if commit == "default" else commit
                if self.calls == 2 and second_commit is not None:
                    sha = second_commit
                return 200, self.source, sha, json.dumps({"schema":1,"commit":sha,"sourceId":self.source,
                    "status":"source-only" if sha is None else "commit-declared"}).encode()
            _, status, marker = next(x for x in m.CHECKS if x[0] == path)
            return status, self.source, (self.commit if commit == "default" else commit), marker or b""
        with patch.object(m, "fetch", side_effect=fake):
            return m.verify("http://127.0.0.1", self.commit, self.source)

    def test_exact_release(self):
        report = self.run_probe()
        self.assertEqual("PASS", report["result"])
        self.assertEqual(9, len(report["checks"]))

    def test_source_only_never_passes(self):
        self.assertEqual("SOURCE_MATCH_COMMIT_UNVERIFIED", self.run_probe(commit=None)["result"])

    def test_stale_commit_even_with_identical_source(self):
        self.assertEqual("FAIL", self.run_probe(commit="c"*40)["result"])

    def test_partial_healthy(self):
        for path, response in [
            ("/health/migrations", (503,self.source,self.commit,b"Unhealthy")),
            ("/board-pilot/board/", (502,None,None,b"")),
            ("/board-pilot/cabinet/teacher.html", (200,self.source,self.commit,b"wrong page")),
            ("/api/v1/teacher/students", (200,self.source,self.commit,b"")),
            ("/health/live", (200,"c"*64,self.commit,b"Healthy")),
            ("/health/ready", (200,None,None,b"Healthy")),
            ("/health/live", (200,self.source,"c"*40,b"Healthy"))]:
            with self.subTest(path=path):
                self.calls = 0
                self.assertEqual("FAIL", self.run_probe(changed_path=path,changed_response=response)["result"])

    def test_version_changes_mid_probe(self):
        self.assertEqual("FAIL", self.run_probe(second_commit="c"*40)["result"])

    def test_unknown_version(self):
        self.assertEqual("FAIL", self.run_probe(changed_path="/health/version",changed_response=(503,None,None,b"{}"))["result"])

    def test_invalid_expected_revision(self):
        with self.assertRaises(ValueError):
            m.verify("http://127.0.0.1","main",self.source)

if __name__ == "__main__":
    unittest.main()
