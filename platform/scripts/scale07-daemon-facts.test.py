import importlib.util
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('facts', Path(__file__).with_name('scale07-daemon-facts.py'))
facts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(facts)


class ProbeTest(unittest.TestCase):
    def test_real_kernel_peer_pidfd_and_owned_disposal_without_docker(self):
        with patch.dict(os.environ, {}, clear=True):
            r = facts.run()
        self.assertEqual(r['status'], 'BLOCKED')
        self.assertFalse(r['daemonAttempted'])
        self.assertIn(r['reason'], ('RUNNER_UNPROVEN', 'UNPRIVILEGED_LINUX_REQUIRED'))
        script = Path(__file__).with_name('scale07-daemon-observation.mjs').resolve()
        import json
        js = '''import assert from 'node:assert/strict';
import {verifyObservedDaemonFacts as verify} from ''' + json.dumps(script.as_uri()) + ''';
const r=JSON.parse(process.argv[1]);
assert.equal(verify(r).runtimeAdmission,'BLOCKED');
assert.throws(()=>verify({...r,status:'OBSERVED_DAEMON_LIFECYCLE'}),/OBSERVATION_UNPROVEN/);
assert.throws(()=>verify({...r,soleWriter:'PROVEN'}),/OBSERVATION_UNPROVEN/);
assert.throws(()=>verify({...r,extra:'raw'}),/OBSERVATION_UNPROVEN/);
'''
        subprocess.run(['node', '--input-type=module', '-e', js, json.dumps(r)], check=True, timeout=5)
        root = Path(tempfile.mkdtemp(prefix='scale07-', dir='/tmp'))
        receipt = facts.identity(root)
        sock = root / 'engine.sock'
        code = '''import socket,sys
s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
s.bind(sys.argv[1]);s.listen(4)
while True:
 c,_=s.accept()
 with c:
  data=c.recv(4096)
  if data: c.sendall(b'HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\nConnection: close\\r\\n\\r\\n{}')
'''
        child = subprocess.Popen([sys.executable, '-c', code, str(sock)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        fd = os.pidfd_open(child.pid)
        try:
            until = time.monotonic() + 5
            while not sock.is_socket() and time.monotonic() < until:
                time.sleep(.02)
            self.assertTrue(sock.is_socket())
            opened, observed = facts.handle(child.pid)
            os.close(opened)
            self.assertEqual(observed, facts.proc(child.pid))
            self.assertTrue(facts.descendant(child.pid, os.getpid()))
            def peer(pid):
                self.assertEqual(pid, child.pid)
            self.assertEqual(facts.request(sock, peer, '/version'), {})
            with self.assertRaises(facts.Blocked):
                facts.request(sock, peer, '/containers/create')
            with self.assertRaises(AssertionError):
                facts.request(sock, lambda pid: self.assertEqual(pid, os.getpid()), '/version')
            self.assertFalse(facts.dead(fd))
            facts.signal_owned(fd, signal.SIGTERM)
            child.wait(timeout=5)
            self.assertTrue(facts.dead(fd))
            # Wrong receipt does not delete anything; symlink target is not traversed.
            (root / 'nested').mkdir()
            (root / 'nested' / 'file').write_text('owned')
            with tempfile.TemporaryDirectory() as foreign:
                sentinel = Path(foreign) / 'sentinel'
                sentinel.write_text('foreign')
                (root / 'link').symlink_to(foreign)
                with self.assertRaises(facts.Blocked):
                    facts.dispose(root, (receipt[0], receipt[1] + 1, *receipt[2:]))
                self.assertTrue(root.exists())
                facts.dispose(root, receipt)
                self.assertFalse(root.exists())
                self.assertEqual(sentinel.read_text(), 'foreign')
        finally:
            if child.poll() is None:
                facts.signal_owned(fd, signal.SIGKILL)
                child.wait(timeout=5)
            os.close(fd)
            if root.exists():
                facts.dispose(root, receipt)


if __name__ == '__main__':
    unittest.main()
