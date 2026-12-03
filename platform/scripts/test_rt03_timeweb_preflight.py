import unittest
from pathlib import Path
from runpy import run_path
probe = run_path(str(Path(__file__).with_name('rt03-timeweb-preflight.py')))
Response, assess, HEALTH, MARKER, HOSTED = (probe[k] for k in ('Response','assess','HEALTH','MARKER','HOSTED'))

class PreflightTests(unittest.TestCase):
    def baseline(self, path):
        if path in HEALTH:
            return Response(200, b"Healthy")
        if path.endswith("/hubs/board"):
            return Response(404, b"")
        return Response(200, HOSTED + b' content="https://example.invalid">')

    def test_existing_site(self):
        self.assertTrue(all(r[2] for r in assess(self.baseline)))

    def test_new_mode_is_not_pre_cutover(self):
        def changed(path):
            if path.endswith("/board/"):
                return Response(200, HOSTED + MARKER)
            return self.baseline(path)
        self.assertFalse(all(r[2] for r in assess(changed)))

    def test_wrong_html_and_unreachable_fail(self):
        for status, body in [(200,b"other page"), (502,b""), (0,b"")]:
            def changed(path):
                return Response(status, body) if path.endswith("/board/") else self.baseline(path)
            self.assertFalse(all(r[2] for r in assess(changed)))

    def test_health_status_not_enough(self):
        def changed(path):
            return Response(200,b"Unhealthy") if path == HEALTH[1] else self.baseline(path)
        self.assertFalse(all(r[2] for r in assess(changed)))

    def test_signalr_route_exists(self):
        def changed(path):
            return Response(403,b"") if path.endswith("/hubs/board") else self.baseline(path)
        self.assertFalse(all(r[2] for r in assess(changed)))

if __name__ == "__main__":
    unittest.main()
