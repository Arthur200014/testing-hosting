import http.server
import importlib.util
import pathlib
import sys
import threading
import time
import unittest

SCRIPT = pathlib.Path(__file__).with_name("timeweb-readonly-check.py")
spec = importlib.util.spec_from_file_location("readonly_check", SCRIPT)
mod = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = mod
spec.loader.exec_module(mod)

class Handler(http.server.BaseHTTPRequestHandler):
    calls = []
    unauthorized = True
    new_preview_route = True
    board_status = 200
    teacher_board_status = 200
    board_signature = True
    redirects = {}
    health_reply = (200, (("Content-Type", "text/plain"),), b"Healthy", 0)

    def redirect_if_set(self):
        location = Handler.redirects.get(self.path)
        if location is None:
            return False
        self.send_response(302)
        self.send_header("Location", location)
        self.end_headers()
        return True

    def do_GET(self):
        Handler.calls.append((self.command, self.path))
        if self.redirect_if_set():
            return
        if self.path in mod.HEALTH_PATHS:
            code, headers, body, delay = Handler.health_reply
            if delay:
                time.sleep(delay)
            self.send_response(code)
            for name, value in headers:
                self.send_header(name, value)
            self.end_headers()
            try:
                self.wfile.write(body)
            except BrokenPipeError:
                pass  # The timeout case deliberately closes the client first.
            return
        if self.path == "/api/v1/teacher/students":
            code = 401 if Handler.unauthorized else 200
        elif self.path == mod.BOARD_CHECKS[0][0]:
            code = Handler.board_status
        elif self.path == mod.BOARD_CHECKS[1][0]:
            code = Handler.teacher_board_status
        elif self.path in ("/fallback-board", "/fallback-cabinet"):
            code = 200
        elif self.path == "/fallback-unauthorized":
            code = 401
        else:
            code = 404
        self.send_response(code)
        self.end_headers()
        if self.path == mod.BOARD_CHECKS[0][0]:
            body = (mod.BOARD_CHECKS[0][2] if Handler.board_signature
                    else b"<html><title>Unrelated page</title></html>")
        elif self.path in (mod.BOARD_CHECKS[1][0], "/fallback-cabinet"):
            body = b"<title>Teacher AI Student</title>"
        elif self.path == "/fallback-board":
            body = mod.BOARD_CHECKS[0][2]
        else:
            body = b"synthetic"
        self.wfile.write(body)

    def do_POST(self):
        Handler.calls.append((self.command, self.path))
        if self.redirect_if_set():
            return
        code = 401 if (self.path == mod.NEW_API_PROBE and Handler.new_preview_route) else 405
        self.send_response(code)
        self.end_headers()
        self.wfile.write(b"synthetic")

    def log_message(self, format, *args):
        pass

class ReadOnlyProbeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def setUp(self):
        Handler.calls = []
        Handler.unauthorized = True
        Handler.new_preview_route = True
        Handler.board_status = 200
        Handler.teacher_board_status = 200
        Handler.board_signature = True
        Handler.redirects = {}
        Handler.health_reply = (200, (("Content-Type", "text/plain"),), b"Healthy", 0)

    def test_health_requires_the_actual_plaintext_contract(self):
        plain = (("Content-Type", "text/plain"),)
        html = (("Content-Type", "text/html"),)
        json_type = (("Content-Type", "application/json"),)
        cases = (
            ("default writer", 200, plain, b"Healthy", 0, True),
            ("explicit charset", 200, (("Content-Type", "text/plain; charset=utf-8"),), b"Healthy\n", 0, True),
            ("HTML containing Healthy", 200, html, b"<html>Healthy</html>", 0, False),
            ("HTML mislabeled as plain text", 200, plain, b"<html>Healthy</html>", 0, False),
            ("literal with wrong type", 200, html, b"Healthy", 0, False),
            ("missing Content-Type", 200, (), b"Healthy", 0, False),
            ("contradictory Content-Type", 200, plain + html, b"Healthy", 0, False),
            ("empty", 200, plain, b"", 0, False),
            ("invalid JSON", 200, json_type, b'{"status": "Healthy"', 0, False),
            ("JSON is not the health contract", 200, json_type, b'{"schema":1,"status":"Healthy"}', 0, False),
            ("nested JSON", 200, json_type, b'{"details":{"status":"Healthy"}}', 0, False),
            ("quoted string", 200, plain, b'"Healthy"', 0, False),
            ("degraded despite 200", 200, plain, b"Degraded", 0, False),
            ("unavailable despite healthy body", 503, plain, b"Healthy", 0, False),
            ("truncated prefix must not pass", 200, plain, b"Healthy" + b" " * mod.BODY_LIMIT + b"other", 0, False),
            ("redirect", 302, (("Location", "/health/live"),), b"", 0, False),
            ("timeout", None, plain, b"Healthy", 0.5, False),
        )
        for name, status, headers, body, delay, ok in cases:
            with self.subTest(case=name):
                Handler.health_reply = (status if status is not None else 200, headers, body, delay)
                result = mod.probe(self.origin, "/health/ready", {200},
                                   timeout=0.1 if status is None else 2)
                self.assertEqual(status, result.status)
                self.assertEqual(ok, result.ok)

    def test_hosted_editor_and_cabinet_are_readable_without_writes(self):
        results = mod.check_all(self.origin)
        self.assertEqual(len(results), 7)
        self.assertTrue(all(item.ok for item in results))
        self.assertEqual(results[len(mod.CHECKS)].status, 401)
        self.assertGreaterEqual(results[0].total_ms, 0)
        expected_calls = [("GET", path) for path, _ in mod.CHECKS]
        expected_calls.append(("POST", mod.NEW_API_PROBE))
        expected_calls.extend(("GET", path) for path, _, _ in mod.BOARD_CHECKS)
        self.assertEqual(Handler.calls, expected_calls)

    def test_canonical_probe_does_not_follow_redirects_to_passing_fallbacks(self):
        board, cabinet = mod.BOARD_CHECKS
        cases = (
            ("GET", board[0], board[1], board[2], "/fallback-board"),
            ("GET", cabinet[0], cabinet[1], cabinet[2], "/fallback-cabinet"),
            ("GET", "/api/v1/teacher/students", {401, 403}, None, "/fallback-unauthorized"),
            ("POST", mod.NEW_API_PROBE, {401, 403}, None, "/fallback-unauthorized"),
        )
        for method, path, allowed, marker, location in cases:
            with self.subTest(method=method, path=path):
                Handler.calls = []
                Handler.redirects = {path: location}
                result = mod.probe(self.origin, path, allowed, method=method, contains=marker)
                self.assertEqual(result.status, 302)
                self.assertFalse(result.ok)
                self.assertEqual(Handler.calls, [(method, path)])

    def test_502_editor_is_detected_even_when_main_api_is_healthy(self):
        Handler.board_status = 502
        results = mod.check_all(self.origin)
        self.assertTrue(all(item.ok for item in results[:5]))
        self.assertFalse(results[5].ok)
        self.assertEqual(results[5].status, 502)
        self.assertTrue(results[6].ok)

    def test_404_editor_is_detected(self):
        Handler.board_status = 404
        results = mod.check_all(self.origin)
        self.assertFalse(results[5].ok)
        self.assertEqual(results[5].status, 404)

    def test_unrelated_http_200_is_not_accepted_as_editor(self):
        Handler.board_signature = False
        results = mod.check_all(self.origin)
        self.assertEqual(results[5].status, 200)
        self.assertFalse(results[5].ok)

    def test_teacher_cabinet_relay_502_is_detected(self):
        Handler.teacher_board_status = 502
        results = mod.check_all(self.origin)
        self.assertTrue(results[5].ok)
        self.assertFalse(results[6].ok)
        self.assertEqual(results[6].status, 502)

    def test_old_api_missing_post_route_is_detected(self):
        Handler.new_preview_route = False
        result = mod.probe(self.origin, mod.NEW_API_PROBE, {401, 403}, method="POST")
        self.assertFalse(result.ok)
        self.assertEqual(result.status, 405)

    def test_unprotected_teacher_endpoint_is_detected(self):
        Handler.unauthorized = False
        result = mod.probe(self.origin, "/api/v1/teacher/students", {401, 403})
        self.assertFalse(result.ok)
        self.assertEqual(result.status, 200)

    def test_failing_health_is_not_reported_healthy(self):
        result = mod.probe(self.origin, "/health/nonexistent", {200})
        self.assertFalse(result.ok)
        self.assertEqual(result.status, 404)

if __name__ == "__main__":
    unittest.main()
