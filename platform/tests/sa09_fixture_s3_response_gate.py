"""Loopback-only test shim that withholds one committed synthetic S3 PUT response."""
import select
import socket
import socketserver
import threading
import time


class FixtureS3ResponseGate:
    def __init__(self, backend_port, bucket, candidate_key):
        if not 1024 < backend_port <= 65535:
            raise ValueError("the S3 fixture requires a high loopback port")
        self.target = ("/" + bucket + "/" + candidate_key).encode("ascii")
        self.backend_port = backend_port
        self.committed_without_reply = threading.Event()
        self.recovery_saw_existing = threading.Event()
        self.active = threading.Event()
        self.lock = threading.Lock()
        self.put_statuses = []
        self.unexpected_puts = 0
        self.failure = None
        self.server = None
        self.thread = None

    def __enter__(self):
        gate = self

        class Tunnel(socketserver.BaseRequestHandler):
            def handle(self):
                try:
                    gate.forward(self.request)
                except (OSError, ValueError) as error:
                    if gate.active.is_set():
                        with gate.lock:
                            # Never retain headers, exception text, URLs, credential or body data.
                            if gate.failure is None:
                                gate.failure = type(error).__name__

        class Server(socketserver.ThreadingTCPServer):
            daemon_threads = True
            request_queue_size = 8

        self.server = Server(("127.0.0.1", 0), Tunnel)
        self.active.set()
        self.thread = threading.Thread(target=self.server.serve_forever,
                                       kwargs={"poll_interval": 0.1}, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *_):
        self.active.clear()
        if self.server is not None:
            self.server.shutdown()
            self.server.server_close()
        if self.thread is not None:
            self.thread.join(timeout=3)

    @property
    def port(self):
        return self.server.server_address[1]

    def forward(self, incoming):
        first_line = bytearray()
        response_head = bytearray()
        recognize_request = True
        observe_reply = False
        scan_first_reply = True
        withhold = False
        incoming.settimeout(4)
        with socket.create_connection(("127.0.0.1", self.backend_port), timeout=4) as upstream:
            upstream.settimeout(4)
            last_activity = time.monotonic()
            upstream_open = True
            while self.active.is_set() and time.monotonic() - last_activity < 25:
                readers = [incoming, upstream] if upstream_open else [incoming]
                readable, _, _ = select.select(readers, [], [], 0.1)
                for stream in readable:
                    try:
                        data = stream.recv(64 * 1024)
                    except ConnectionResetError:
                        if withhold and stream is incoming:
                            return
                        if withhold and stream is upstream:
                            upstream_open = False
                            continue
                        raise
                    if not data:
                        if withhold and stream is upstream:
                            upstream_open = False
                            continue
                        return
                    last_activity = time.monotonic()
                    if stream is incoming:
                        if recognize_request:
                            first_line.extend(data)
                            end = first_line.find(b"\r\n")
                            if end >= 0:
                                fields = bytes(first_line[:end]).split(b" ")
                                observe_reply = (
                                    len(fields) == 3 and fields[0] == b"PUT" and
                                    fields[1].partition(b"?")[0] == self.target
                                )
                                if len(fields) == 3 and fields[0] == b"PUT" and not observe_reply:
                                    with self.lock:
                                        self.unexpected_puts += 1
                                recognize_request = False
                                first_line.clear()
                            elif len(first_line) > 8192:
                                raise ValueError("fixture request line exceeded its limit")
                        # Do not rewrite Host, framing, payload or signatures.
                        upstream.sendall(data)
                        continue

                    if withhold:
                        continue
                    if not scan_first_reply:
                        incoming.sendall(data)
                        continue
                    response_head.extend(data)
                    while scan_first_reply:
                        end = response_head.find(b"\r\n\r\n")
                        if end < 0:
                            if len(response_head) > 32768:
                                raise ValueError("fixture response header exceeded its limit")
                            break
                        if end > 32768:
                            raise ValueError("fixture response header exceeded its limit")
                        header = bytes(response_head[:end + 4])
                        line = header.split(b"\r\n", 1)[0].split(b" ", 2)
                        if len(line) < 2 or not line[0].startswith(b"HTTP/1.") or not line[1].isdigit():
                            raise ValueError("fixture expected an HTTP/1.x response")
                        status = int(line[1])
                        del response_head[:end + 4]
                        if 100 <= status < 200:
                            incoming.sendall(header)
                            continue
                        scan_first_reply = False
                        if observe_reply:
                            with self.lock:
                                self.put_statuses.append(status)
                                if status == 200 and not self.committed_without_reply.is_set():
                                    withhold = True
                                    self.committed_without_reply.set()
                                elif status == 412 and self.committed_without_reply.is_set():
                                    self.recovery_saw_existing.set()
                        if not withhold:
                            # Hop-by-hop close only: force a fresh monitored connection per request.
                            lines = header[:-4].split(b"\r\n")
                            lines = [field for field in lines if field.partition(b":")[0].lower()
                                     not in (b"connection", b"keep-alive", b"proxy-connection")]
                            close_header = b"\r\n".join(lines + [b"Connection: close", b"", b""])
                            incoming.sendall(close_header + response_head)
                        response_head.clear()
