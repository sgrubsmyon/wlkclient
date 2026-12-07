# Local print agent

The browser cannot open `/dev/ttyUSB0` or call `lp`, so this small service runs
on each POS PC. The client fetches the ESC/POS bytes from the API
(`GET /verkauf/{nr}/escpos`) and posts them to the agent on `127.0.0.1`; the
agent forwards them to the receipt printer.

Two backends are available and can be switched without changing code:

| `mode`   | What it does |
|----------|--------------|
| `cups`   | `lp -d <printer> -o raw -` — the CUPS queue passes the ESC/POS bytes through unchanged. This is what the Java POS effectively did. |
| `device` | Writes the bytes directly to `<device>` (e.g. `/dev/ttyUSB0`), bypassing CUPS. |

`cups` is the default and the safer choice. Use `device` only if the direct
device path is configured and permitted.

## Run

Requires Python 3.10+; no third-party packages.

```sh
python3 print_agent.py
```

The default endpoint is `http://127.0.0.1:9191`:

- `POST /print` with the raw receipt bytes (`application/octet-stream`)
- `POST /display` with `{"lines": ["row 1", "row 2"]}` for the customer display
- `GET /health` reports the active mode, target and customer display

Switch the backend in `config.json`:

```json
{
	"host": "127.0.0.1",
	"port": 9191,
	"mode": "cups",
	"printer": "quittungsdrucker",
	"device": "/dev/ttyUSB0",
	"display_device": "",
	"display_baudrate": 9600,
	"display_width": 20,
	"allowed_origins": ["https://wlk.example.lan", "http://localhost:5173"]
}
```

or override it on the command line:

```sh
python3 print_agent.py --mode device --device /dev/ttyUSB0
python3 print_agent.py --mode cups --printer quittungsdrucker
```

Set `allowed_origins` to the origin under which the web client is served. The
agent accepts only these browser origins (requests without an `Origin` header,
e.g. `curl`, are allowed). This keeps arbitrary websites from sending printer
commands or opening the cash drawer.

## CUPS mode

The queue must exist and must not convert the job. Either use a raw queue
(`Generic / Raw Queue`) or a generic ESC/P driver, and point it at the printer
(e.g. `serial:/dev/ttyUSB0?baud=9600+bits=8+parity=none+flow=dtrdsr`). Test it
from the POS PC:

```sh
lp -d quittungsdrucker -o raw /path/to/test.bin
```

## Device mode

Give the POS user access to the device (as in the Java POS setup):

```sh
sudo adduser "$USER" lp
# /etc/udev/rules.d/99-own.rules
KERNEL=="ttyUSB0", GROUP="lp", MODE="0660"
```

Direct writes bypass CUPS, so the serial line must be configured yourself, for
example:

```sh
stty -F /dev/ttyUSB0 9600 cs8 -parenb -cstopb
```

The device is written exactly as received; no newline or encoding conversion is
applied.

## Customer display (optional)

A serial VFD (Wincor Nixdorf/Siemens BA63 on a USB-to-serial adapter) shows the
line items and the amount to pay. Set `display_device` (e.g. `/dev/ttyUSB1`) and
the baud rate of the display; `display_width` is the number of characters per
row (20 for the BA63). Leave `display_device` empty to disable the display.

The agent writes ESC/POS to the port, so the serial line is configured with the
port settings (8n1, no flow control). It needs `pyserial` only when a display is
configured:

```sh
pip install pyserial
```

`POST /display` takes two text rows; the agent pads and truncates them to
`display_width` and encodes them as CP858 (so `€` works).

## Auto-start (optional)

A user service keeps the agent running while the cashier is logged in:

```ini
# ~/.config/systemd/user/wlk-print-agent.service
[Unit]
Description=Weltladenkasse print agent

[Service]
ExecStart=/usr/bin/python3 %h/wlkclient/print-agent/print_agent.py
Restart=on-failure

[Install]
WantedBy=default.target
```

```sh
systemctl --user daemon-reload
systemctl --user enable --now wlk-print-agent.service
```

## Tests

```sh
python3 -m unittest
```
