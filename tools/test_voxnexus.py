"""Local protocol tests with a synthetic CLI. No weights or network service needed."""

import contextlib
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import voxnexus as vox


ALLOWED = "http://localhost:3000"
FIXTURE = """#!/usr/bin/env python3
import sys, time
assert sys.argv[1]=='--model' and sys.argv[3]=='--source'
assert sys.argv[4] in ('zh-TW','en')
assert sys.argv[5:]==['--target','ja','--max-output-tokens','96']
line=sys.stdin.buffer.read().decode('utf-8')
assert line.endswith('\\n') and line.count('\\n')==1
phrase=line.strip()
if phrase=='timeout': time.sleep(3)
if phrase=='failed':
    print(phrase,file=sys.stderr)
    raise SystemExit(1)
if phrase=='multiline': print('extra')
if phrase=='library': assert sys.argv[4]=='en'
if phrase=='趕上了': assert sys.argv[4]=='zh-TW'
sys.stdout.buffer.write(('図書館' if phrase=='library' else '間に合った').encode('utf-8')+b'\\n')
"""


class Validation(unittest.TestCase):
    def test_origins(self):
        valid = [
            ALLOWED,
            "https://yomu.local",
            "https://example.org:4443",
            "chrome-extension://" + "a" * 32,
            "http://[::1]:3000",
        ]
        for value in valid:
            self.assertEqual(vox.origin(value), value)
        for value in [
            "null",
            "*",
            "file:///abc",
            "https://user@domain.test",
            "http://[::1]/",
            "https://localhost:12345/",
            "http://one,http://two",
            "https://invalid:0",
            "http://*.example.org",
            "http://a#fragment",
            "https://host?x",
            "https://host:\n",
            "chrome-extension://xyz",
            "https://bad host",
            "chrome-extension://" + "x" * 32,
        ]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                vox.origin(value)

    def test_short_expression_only(self):
        self.assertEqual(vox.payload(b'{"source":"en","text":"hello"}'), ("en", "hello"))
        self.assertEqual(
            len(vox.payload(json.dumps({"source": "en", "text": "a" * 100}).encode())[1]), 100
        )
        for value in [
            "",
            "  ",
            "a" * 101,
            "one\rsecond",
            "\t",
            "x\n",
            "x\x00",
            "\ud800",
            7,
            [],
            None,
        ]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                vox.payload(json.dumps({"source": "en", "text": value}).encode())
        for data in [
            b"[]",
            b"{}",
            b'{"source":"fr","text":"yes"}',
            b'{"text":"go","text":"duplicate","source":"en"}',
            b'{"source":"en","text":"a","target":"en"}',
        ]:
            with self.assertRaises(ValueError):
                vox.payload(data)

    def test_model_size_and_digest(self):
        with tempfile.TemporaryDirectory() as directory:
            model = Path(directory) / "test.gguf"
            model.write_bytes(b"fixture")
            with self.assertRaises(ValueError):
                vox.verify_model(model)
            with patch.object(vox, "MODEL_SIZE", 7), self.assertRaises(ValueError):
                vox.verify_model(model)


@unittest.skipIf(os.name == "nt", "Fixture CLI uses a POSIX shebang")
class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        root = Path(cls.directory.name)
        exe = root / "fixture cli"
        exe.write_text(FIXTURE, encoding="utf-8")
        exe.chmod(0o700)
        model = root / "test file.gguf"
        model.write_bytes(b"fixture")
        with (
            patch.object(vox, "MODEL_SIZE", 7),
            patch.object(vox, "MODEL_SHA256", hashlib.sha256(b"fixture").hexdigest()),
        ):
            engine = vox.Engine(exe, model)
        with patch.object(vox, "ADDRESS", ("127.0.0.1", 0)):
            cls.server = vox.Connector(ALLOWED, engine)
        cls.thread = threading.Thread(
            target=cls.server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True
        )
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()
        cls.directory.cleanup()

    def request(
        self,
        status,
        method="POST",
        headers=None,
        path="/translate",
        text="library",
        source="en",
        raw=None,
    ):
        request_headers = {"Host": vox.HOST, "Origin": ALLOWED, "Content-Type": "application/json"}
        request_headers.update(headers or {})
        conn = http.client.HTTPConnection(*self.server.server_address, timeout=3)
        body = raw if raw is not None else json.dumps({"source": source, "text": text}).encode()
        try:
            conn.request(method, path, body=body, headers=request_headers)
            response = conn.getresponse()
            result = response.read()
            self.assertEqual(response.status, status)
            self.assertEqual(response.headers.get("Cache-Control"), "no-store")
            if status in (403, 501):
                self.assertIsNone(response.headers.get("Access-Control-Allow-Origin"))
            else:
                self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), ALLOWED)
            return response, result
        finally:
            conn.close()

    def test_cors(self):
        headers = {
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
            "Access-Control-Request-Private-Network": "true",
        }
        response, _ = self.request(204, "OPTIONS", headers, raw=b"")
        self.assertEqual(response.headers.get("Access-Control-Allow-Private-Network"), "true")
        self.request(403, "OPTIONS", {**headers, "Access-Control-Request-Method": "DELETE"})
        self.request(403, "OPTIONS", {**headers, "Access-Control-Request-Headers": "Authorization"})
        self.request(403, headers={"Host": "localhost:17439"})
        self.request(403, headers={"Origin": "null"})
        self.request(403, headers={"Origin": "https://other.example"})
        self.request(403, path="/translate?from=web")
        self.request(501, method="GET")
        self.request(415, headers={"Content-Type": "text/plain"})
        self.request(413, raw=b"a" * 2048)
        self.request(400, source="de")
        self.request(400, text="too\nmany")
        self.request(400, text="a" * 101)

    def test_translation(self):
        with contextlib.redirect_stderr(io.StringIO()) as captured:
            self.assertEqual(json.loads(self.request(200)[1]), {"translation": "図書館"})
            self.assertEqual(
                json.loads(self.request(200, text="趕上了", source="zh-TW")[1]),
                {"translation": "間に合った"},
            )
            self.assertEqual(self.request(502, text="failed")[1], b"")
            self.request(502, text="multiline")
            with patch.object(vox, "CLI_TIMEOUT", 0.12):
                self.request(504, text="timeout")
            with self.server.slot:
                self.request(429)
            self.assertEqual(captured.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
