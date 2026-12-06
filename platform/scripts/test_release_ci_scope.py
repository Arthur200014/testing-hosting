import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location("scope",pathlib.Path(__file__).with_name("release-ci-scope.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class ReleaseScopeTests(unittest.TestCase):
    def test_browser_only_workspace_harness(self):
        self.assertEqual("none",m.classify(["platform/teacher-session-browser.mjs"]))
        self.assertEqual("none",m.classify([
            "platform/teacher-session-browser.mjs",
            "platform/tests/teacher-session-browser.mjs",
            "platform/scripts/release-ci-scope.py",
            "platform/scripts/test_release_ci_scope.py",
            ".github/workflows/native-homework-browser.yml",
        ]))
        self.assertEqual("full",m.classify([
            "platform/tests/teacher-session-browser.mjs",
            "platform/src/Platform.Api/IdentityAccess/TeacherAuthentication.cs",
        ]))
    def test_docs_only(self):
        self.assertEqual("none",m.classify([".ai/tasks.md","docs/deployment/x.md"]))
    def test_release_paths(self):
        self.assertEqual("release",m.classify(["platform/Dockerfile","platform/scripts/verify-release.py"]))
    def test_exact_program_wiring(self):
        before="old middleware\nold health routes\n"
        after=m.WIRING+before+m.VERSION
        self.assertEqual("release",m.classify([m.PROGRAM,"platform/Dockerfile"],before,after))
        self.assertEqual("full",m.classify([m.PROGRAM,"platform/Dockerfile"],before,after+"unreviewed endpoint"))
    def test_mixed_and_unknown(self):
        for other in ["platform/src/Platform.Api/Homework/NativeHomeworkService.cs","compose.yaml",
                      "platform/src/Platform.Api/Persistence/Migrations/new.cs","platform/teacher.html"]:
            self.assertEqual("full",m.classify(["platform/Dockerfile",other]))
        self.assertEqual("full",m.classify([m.PROGRAM]))
    def test_deletion_or_missing_wiring(self):
        self.assertEqual("full",m.classify([m.PROGRAM,"platform/Dockerfile"],m.WIRING+"old","old"))

if __name__=="__main__":
    unittest.main()
