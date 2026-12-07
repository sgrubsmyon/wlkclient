"""Tests for the local print agent (stdlib only: `python3 -m unittest`)."""
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import print_agent


class BackendTest(unittest.TestCase):
    def test_device_mode_writes_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            device = Path(tmp) / "printer"
            print_agent.print_bytes(
                {"mode": "device", "device": str(device)}, b"\x1b@Bon"
            )
            self.assertEqual(device.read_bytes(), b"\x1b@Bon")

    def test_cups_mode_uses_raw_lp(self):
        with mock.patch("print_agent.subprocess.run") as run:
            print_agent.print_bytes(
                {"mode": "cups", "printer": "quittungsdrucker"}, b"\x1b@Bon"
            )
        args, kwargs = run.call_args
        self.assertEqual(args[0], ["lp", "-d", "quittungsdrucker", "-o", "raw", "-"])
        self.assertEqual(kwargs["input"], b"\x1b@Bon")
        self.assertTrue(kwargs["check"])

    def test_unknown_mode_fails(self):
        with self.assertRaises(print_agent.PrintError):
            print_agent.print_bytes({"mode": "other"}, b"x")


class DisplayTest(unittest.TestCase):
    def test_rows_are_padded_and_truncated(self):
        data = print_agent.display_bytes(
            {"display_width": 20}, ["Kurzname der zu lang ist", "2 x 1,99 € = 3,98 €"]
        )
        self.assertTrue(data.startswith(print_agent.DISPLAY_INIT + print_agent.DISPLAY_CODEPAGE))
        self.assertIn(print_agent.DISPLAY_CLEAR, data)
        self.assertEqual(
            data.split(print_agent.DISPLAY_HOME)[1],
            "Kurzname der zu lang".encode("cp858")
            + print_agent.DISPLAY_SECOND_ROW
            + "2 x 1,99 € = 3,98 € ".encode("cp858"),
        )

    def test_missing_rows_are_blanked(self):
        data = print_agent.display_bytes({"display_width": 4}, [])
        self.assertEqual(
            data.split(print_agent.DISPLAY_HOME)[1],
            b"    " + print_agent.DISPLAY_SECOND_ROW + b"    ",
        )

    def test_without_device_nothing_is_written(self):
        with mock.patch("serial.Serial") as port:
            print_agent.write_display({}, ["Zeile 1", "Zeile 2"])
        port.assert_not_called()

    def test_device_receives_the_frame(self):
        with mock.patch("serial.Serial") as port:
            print_agent.write_display(
                {"display_device": "/dev/ttyUSB1", "display_baudrate": 9600, "display_width": 20},
                ["Herzlich Willkommen", "im WELTLADEN BONN"],
            )
        args, _ = port.call_args
        self.assertEqual(args, ("/dev/ttyUSB1", 9600))
        frame = port.return_value.__enter__.return_value.write.call_args[0][0]
        self.assertIn(b"Herzlich Willkommen", frame)
        self.assertIn(b"im WELTLADEN BONN", frame)


class HttpTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.device = Path(self.tmp.name) / "printer"
        self.config = {
            "host": "127.0.0.1",
            "port": 0,
            "mode": "device",
            "device": str(self.device),
            "printer": "quittungsdrucker",
            "max_bytes": 16,
            "allowed_origins": ["https://wlk.example.lan"],
        }
        self.server = print_agent.PrintServer(("127.0.0.1", 0), self.config)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.tmp.cleanup()

    def request(self, method, path="/print", body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response, data

    def test_print_writes_device_and_allows_origin(self):
        response, _ = self.request(
            "POST", body=b"\x1b@Bon", headers={
                "Content-Type": "application/octet-stream",
                "Origin": "https://wlk.example.lan",
            },
        )
        self.assertEqual(response.status, 204)
        self.assertEqual(
            response.getheader("Access-Control-Allow-Origin"), "https://wlk.example.lan"
        )
        self.assertEqual(self.device.read_bytes(), b"\x1b@Bon")

    def test_preflight_allows_private_network(self):
        response, _ = self.request("OPTIONS", headers={
            "Origin": "https://wlk.example.lan",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Private-Network": "true",
        })
        self.assertEqual(response.status, 204)
        self.assertEqual(response.getheader("Access-Control-Allow-Private-Network"), "true")

    def test_foreign_origin_is_rejected(self):
        response, _ = self.request(
            "POST", body=b"x", headers={"Origin": "https://evil.example"}
        )
        self.assertEqual(response.status, 403)
        self.assertFalse(self.device.exists())

    def test_oversized_body_is_rejected(self):
        response, body = self.request(
            "POST", body=b"x" * 17, headers={"Content-Length": "17"}
        )
        self.assertEqual(response.status, 413)
        self.assertIn("16", json.loads(body)["detail"])

    def test_health_reports_mode(self):
        response, body = self.request("GET", "/health")
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(body)["mode"], "device")

    def test_display_without_device_is_a_no_op(self):
        response, _ = self.request(
            "POST", "/display", body=json.dumps({"lines": []}),
            headers={"Content-Type": "application/json", "Origin": "https://wlk.example.lan"},
        )
        self.assertEqual(response.status, 204)
        self.assertFalse(self.device.exists())

    def test_display_rejects_a_bad_payload(self):
        response, _ = self.request(
            "POST", "/display", body=json.dumps({"text": "a"}),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(response.status, 400)


if __name__ == "__main__":
    unittest.main()
