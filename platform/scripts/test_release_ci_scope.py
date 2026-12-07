import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location("scope",pathlib.Path(__file__).with_name("release-ci-scope.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class ReleaseScopeTests(unittest.TestCase):
    def test_video_contract_only_changes_select_video_scope(self):
        self.assertEqual("video",m.classify(list(m.VIDEO_CONTRACT_FILES) + [".ai/tasks.md"]))
        self.assertEqual("video",m.classify(["platform/tests/Platform.Api.IntegrationTests/VideoConferencing/VideoProviderContractTests.cs"]))
        self.assertEqual("full",m.classify(["platform/src/Platform.Api/VideoConferencing/CallSessionCoordinator.cs",
            "platform/src/Platform.Api/IdentityAccess/TeacherAuthentication.cs"]))
        self.assertEqual("release",m.classify(["platform/scripts/release-ci-scope.py", ".github/workflows/homework-import-integration.yml"]))
        self.assertEqual("full",m.classify(["platform/teacher-session-browser.mjs"]))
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
