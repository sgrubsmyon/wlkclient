#!/usr/bin/env python3
"""Local ESC/POS print agent for the Weltladenkasse web client.

The browser cannot write to `/dev/ttyUSB0` or call `lp`. It fetches the receipt
bytes from the API and POSTs them to this agent on localhost, which forwards
them to the printer either through CUPS or directly to the device.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DEFAULT_CONFIG = Path(__file__).with_name("config.json")

DEFAULTS = {
    "host": "127.0.0.1",
    "port": 9191,
    "mode": "cups",  # cups | device
    "printer": "quittungsdrucker",
    "device": "/dev/ttyUSB0",
    "max_bytes": 64 * 1024,
    "allowed_origins": [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
}


class PrintError(Exception):
    """The chosen backend could not print."""


def load_config(path: Path) -> dict:
    config = dict(DEFAULTS)
    if path.exists():
        config.update(json.loads(path.read_text(encoding="utf-8")))
    elif path != DEFAULT_CONFIG:
        raise SystemExit(f"Config file not found: {path}")
    return config


def print_bytes(config: dict, data: bytes) -> None:
    """Send one job through CUPS or write it straight to the device."""
    if not data:
        raise PrintError("empty print job")

    mode = config["mode"]
    if mode == "cups":
        try:
            subprocess.run(
                ["lp", "-d", config["printer"], "-o", "raw", "-"],
                input=data,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                check=True,
            )
        except FileNotFoundError as exc:
            raise PrintError("lp not found; install the CUPS client") from exc
        except subprocess.CalledProcessError as exc:
            message = exc.stderr.decode("utf-8", "replace").strip()
            raise PrintError(message or "lp failed") from exc
        return

    if mode == "device":
        try:
            with open(config["device"], "wb") as device:
                device.write(data)
        except OSError as exc:
            raise PrintError(f"{config['device']}: {exc}") from exc
        return

    raise PrintError(f"unknown mode: {mode}")


class PrintServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, config: dict):
        self.config = config
        super().__init__(address, PrintHandler)


class PrintHandler(BaseHTTPRequestHandler):
    server_version = "WlkPrintAgent/1.0"

    def _origin_allowed(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        allowed = self.server.config.get("allowed_origins", [])
        return "*" in allowed or origin in allowed

    def _cors_headers(self) -> None:
        """Add CORS headers (call after `send_response`)."""
        origin = self.headers.get("Origin")
        if not origin or not self._origin_allowed():
            return
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self._cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
        if not self._origin_allowed():
            self._send_json(403, {"detail": "origin not allowed"})
            return
        self.send_response(204)
        self._cors_headers()
        if self.headers.get("Access-Control-Request-Private-Network") == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if self.path != "/health":
            self._send_json(404, {"detail": "not found"})
            return
        config = self.server.config
        self._send_json(200, {
            "mode": config["mode"],
            "printer": config["printer"],
            "device": config["device"],
        })

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/print":
            self._send_json(404, {"detail": "not found"})
            return
        if not self._origin_allowed():
            self._send_json(403, {"detail": "origin not allowed"})
            return

        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self._send_json(400, {"detail": "Content-Length required"})
            return
        limit = int(self.server.config.get("max_bytes", DEFAULTS["max_bytes"]))
        if length <= 0:
            self._send_json(400, {"detail": "empty body"})
            return
        if length > limit:
            self._send_json(413, {"detail": f"body larger than {limit} bytes"})
            return

        data = self.rfile.read(length)
        if len(data) != length:
            self._send_json(400, {"detail": "incomplete body"})
            return
        try:
            print_bytes(self.server.config, data)
        except PrintError as exc:
            self._send_json(502, {"detail": str(exc)})
            return
        self.send_response(204)
        self._cors_headers()
        self.end_headers()

    def log_message(self, format: str, *args) -> None:
        sys.stderr.write(f"{self.address_string()} - {format % args}\n")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--host")
    parser.add_argument("--port", type=int)
    parser.add_argument("--mode", choices=("cups", "device"))
    parser.add_argument("--printer")
    parser.add_argument("--device")
    args = parser.parse_args(argv)

    config = load_config(args.config)
    for key in ("host", "port", "mode", "printer", "device"):
        value = getattr(args, key)
        if value is not None:
            config[key] = value
    if config["mode"] not in ("cups", "device"):
        parser.error("mode must be 'cups' or 'device'")

    server = PrintServer((config["host"], int(config["port"])), config)
    if config["mode"] == "cups":
        target = f"CUPS queue {config['printer']}"
    else:
        target = f"device {config['device']}"
    print(f"Print agent on http://{config['host']}:{config['port']} -> {target}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
