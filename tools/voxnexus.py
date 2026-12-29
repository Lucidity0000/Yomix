#!/usr/bin/env python3
"""Yomu's optional local-only VoxNexus MT 0.6B Q4_0 adapter. Python 3.10+."""

import argparse
import hashlib
import ipaddress
import json
import os
import re
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit

ADDRESS = ("127.0.0.1", 17439)
HOST = "127.0.0.1:17439"
MODEL_SIZE = 362850848
MODEL_SHA256 = "8e5bb02399d158d5d4ddf0f9a705115b60d8c2af4f301de43d2bcea7e2b9cd97"
CLI_TIMEOUT = 60
MAX_BYTES = 1024
LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


def origin(value: str) -> str:
    """Accept only an exact serialized browser origin, with no credentials or URL path."""
    if re.fullmatch(r"chrome-extension://[a-p]{32}", value):
        return value
    if not value.isascii() or any(c.isspace() for c in value):
        raise ValueError("Use a single ASCII origin.")
    url = urlsplit(value)
    host = url.hostname
    if url.scheme not in ("http", "https") or not host or len(host) > 253:
        raise ValueError("Expected an HTTP, HTTPS or Chrome extension origin.")
    if ":" in host:
        host = "[" + ipaddress.IPv6Address(host).compressed + "]"
        if "%" in host:
            raise ValueError("Scoped IPv6 is unsupported.")
    elif re.fullmatch(r"[0-9.]+", host):
        host = str(ipaddress.IPv4Address(host))
    elif any(not LABEL.fullmatch(label) for label in host.split(".")):
        raise ValueError("Invalid host.")
    port = url.port
    suffix = "" if port is None or port == (443 if url.scheme == "https" else 80) else f":{port}"
    if port == 0 or value != f"{url.scheme}://{host}{suffix}":
        raise ValueError(
            "Use a browser origin without a path, query, credentials or trailing slash."
        )
    return value


def verify_model(path: Path) -> None:
    if not path.is_file() or path.stat().st_size != MODEL_SIZE:
        raise ValueError("Expected the published VoxNexus-MT-0.6B-Q4_0.gguf file.")
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != MODEL_SHA256:
        raise ValueError("Model checksum mismatch.")


def unique(items):
    values = dict(items)
    if len(values) != len(items):
        raise ValueError("Duplicate field.")
    return values


def payload(data: bytes) -> tuple[str, str]:
    body = json.loads(data.decode("utf-8"), object_pairs_hook=unique)
    if not isinstance(body, dict) or body.keys() != {"source", "text"}:
        raise ValueError("Expected source and text.")
    text, source = body["text"], body["source"]
    if source not in ("en", "zh-TW"):
        raise ValueError("Unexpected language.")
    if not isinstance(text, str) or not text.strip() or len(text) > 100:
        raise ValueError("Expected a short expression.")
    if len(text.splitlines()) != 1 or any(ord(c) < 32 or c in "\x7f\x85\u2028\u2029" for c in text):
        raise ValueError("Expected a single line.")
    text.encode("utf-8", "strict")
    return source, text


class Engine:
    """Configured once by the local operator. No path or flag is supplied by the request."""

    def __init__(self, cli: Path, model: Path):
        self.cli = cli.resolve(strict=True)
        if not self.cli.is_file() or not os.access(self.cli, os.X_OK):
            raise ValueError("A trusted executable CLI is required.")
        if os.name == "nt" and self.cli.suffix.lower() != ".exe":
            raise ValueError("Use a native .exe on Windows.")
        self.model = model.resolve(strict=True)
        self.identity = self.stamp()
        verify_model(self.model)

    def stamp(self):
        stat = self.model.stat()
        return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns

    def translate(self, source: str, text: str) -> str:
        if self.identity != self.stamp():
            raise ValueError("Model changed. Restart the connector to verify it.")
        cmd = [
            str(self.cli),
            "--model",
            str(self.model),
            "--source",
            source,
            "--target",
            "ja",
            "--max-output-tokens",
            "96",
        ]
        result = subprocess.run(
            cmd,
            input=(text + "\n").encode("utf-8"),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=CLI_TIMEOUT,
            check=True,
            shell=False,
        )
        translation = result.stdout.decode("utf-8", "strict").strip()
        if (
            not translation
            or len(translation) > 300
            or len(translation.splitlines()) != 1
            or "\x00" in translation
        ):
            raise ValueError("Invalid CLI output.")
        return translation


class Connector(ThreadingHTTPServer):
    allow_reuse_address = False

    def __init__(self, allowed: str, engine: Engine):
        self.allowed = origin(allowed)
        self.engine = engine
        self.slot = Lock()
        super().__init__(ADDRESS, Handler)

    def handle_error(self, request, client_address):
        # Never persist browser requests, source fragments or subprocess errors.
        pass


class Handler(BaseHTTPRequestHandler):
    server: Connector
    timeout = 5

    def log_message(self, fmt, *args):
        pass

    def send_error(self, code, message=None, explain=None):
        self.respond(code)

    def one(self, name):
        values = self.headers.get_all(name, [])
        return values[0] if len(values) == 1 else None

    def respond(self, status, body=None, cors=False):
        data = b"" if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response_only(status)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Vary", "Origin")
        self.send_header("Connection", "close")
        if cors:
            self.send_header("Access-Control-Allow-Origin", self.server.allowed)
            if self.command == "OPTIONS":
                self.send_header("Access-Control-Allow-Methods", "POST")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                if self.one("Access-Control-Request-Private-Network") == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()
        self.close_connection = True
        if data:
            self.wfile.write(data)

    def allowed(self):
        return (
            self.one("Host") == HOST
            and self.one("Origin") == self.server.allowed
            and self.path == "/translate"
            and self.requestline.split()[1] == "/translate"
            and "Transfer-Encoding" not in self.headers
            and "Content-Encoding" not in self.headers
            and "Cookie" not in self.headers
            and "Authorization" not in self.headers
        )

    def do_OPTIONS(self):
        if (
            not self.allowed()
            or self.one("Access-Control-Request-Method") != "POST"
            or (self.one("Access-Control-Request-Headers") or "").strip().lower() != "content-type"
        ):
            return self.respond(403)
        self.respond(204, cors=True)

    def do_POST(self):
        if not self.allowed():
            return self.respond(403)
        if not re.fullmatch(
            r"application/json(?:;\s*charset=utf-8)?", self.one("Content-Type") or "", re.I
        ):
            return self.respond(415, cors=True)
        raw_size = self.one("Content-Length") or ""
        if not re.fullmatch(r"[0-9]{1,4}", raw_size) or not 0 < int(raw_size) <= MAX_BYTES:
            return self.respond(413, cors=True)
        try:
            data = self.rfile.read(int(raw_size))
            if len(data) != int(raw_size):
                return self.respond(400, cors=True)
            source, text = payload(data)
        except (ValueError, RecursionError, TimeoutError):
            return self.respond(400, cors=True)
        if not self.server.slot.acquire(blocking=False):
            return self.respond(429, cors=True)
        try:
            translated = self.server.engine.translate(source, text)
        except subprocess.TimeoutExpired:
            return self.respond(504, cors=True)
        except (OSError, ValueError, subprocess.SubprocessError):
            return self.respond(502, cors=True)
        finally:
            self.server.slot.release()
        self.respond(200, {"translation": translated}, cors=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", required=True, type=origin)
    parser.add_argument("--cli", required=True, type=Path)
    parser.add_argument("--model", required=True, type=Path)
    args = parser.parse_args()
    try:
        with Connector(args.origin, Engine(args.cli, args.model)) as server:
            print(
                f"Yomu VoxNexus listening at http://{HOST} for {args.origin}. Press Ctrl+C to stop."
            )
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
