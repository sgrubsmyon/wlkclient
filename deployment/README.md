# Deploying the web client (`wlkclient`)

`wlkclient` is a SvelteKit application built with `@sveltejs/adapter-bun`. It
runs as a standalone **Bun** server on `127.0.0.1:3000`; nginx terminates TLS
and forwards everything to it. The API (`wlkserver`) runs on
`127.0.0.1:8000`. Because the client serves the pages, the assets and the `/api`
proxy, the browser only ever talks to one origin.

`/api` must go through the Bun server, not straight to uvicorn: the client
turns the httpOnly login cookie into the bearer token the API expects. A direct
request to port 8000 would answer 401.

The files in this directory:

| File | Purpose |
|------|---------|
| `wlkclient.service` | systemd unit for the Bun server |
| `nginx-wlkclient.conf` | TLS site, reverse proxy and `/aktuelle-quittung` |
| `wlk-print-agent.service` | optional user unit for the print agent on a POS PC |

Deploy `wlkserver` first, following `../wlkserver/deployment/README.md`. The
site config here is a copy of `../wlkserver/deployment/nginx-wlkserver.conf`;
use one of the two, never both.

## 0. Prerequisites

The API is running on `http://127.0.0.1:8000` (`--root-path /api`), nginx is
installed, and the TLS certificate exists. If you have not created the internal
CA yet, do it from the `wlkclient` repository root (adjust the path if the two
checkouts are not siblings):

```
sudo ../wlkserver/deployment/make_tls_cert.sh wlk.example.lan 192.168.1.50
```

Install Bun system-wide, because the service user has no login shell and
`ExecStart` expects `/usr/local/bin/bun`:

```
curl -fsSL https://bun.com/install | bash
sudo ln -sf "$HOME/.bun/bin/bun" /usr/local/bin/bun
/usr/local/bin/bun --version
```

Adjust `ExecStart` in `wlkclient.service` if Bun lives elsewhere.

## 1. Create the service user

```
sudo useradd --system --home /opt/wlkclient --shell /usr/sbin/nologin wlkclient
```

## 2. Copy the code and build

From the `wlkclient` repository root:

```
sudo mkdir -p /opt/wlkclient
sudo rsync -a --delete --exclude .git --exclude svelte-kit/node_modules \
    --exclude svelte-kit/build ./ /opt/wlkclient/
sudo chown -R wlkclient:wlkclient /opt/wlkclient
sudo -u wlkclient sh -c 'cd /opt/wlkclient/svelte-kit && /usr/local/bin/bun install && /usr/local/bin/bun run build'
```

`bun run build` is `bun --bun vite build`; the standalone server is written to
`/opt/wlkclient/svelte-kit/build`. `node_modules` must stay in place, so the
runtime can resolve the dependencies.

Vite 8 uses Rolldown's native binding. Rolldown 1.2.18 crashes with `SIGILL`
("Illegal instruction") on x86-64 CPUs without AVX2/BMI2 (older Xeons,
Celerons); the committed `bun.lock` pins 1.2.19, which fixes this. Keep the
lockfile and do not downgrade Rolldown.

## 3. Configure

The unit sets the environment; edit it directly or use a systemd drop-in
(`sudo systemctl edit wlkclient`):

| Variable | Value | Meaning |
|----------|-------|---------|
| `HOST` | `127.0.0.1` | listen on localhost only |
| `PORT` | `3000` | nginx forwards here |
| `ORIGIN` | `https://wlk.example.lan` | exact public origin |
| `API_URL` | `http://127.0.0.1:8000` | API address, **without** `/api` |
| `BODY_SIZE_LIMIT` | `10M` | matches nginx; the Bun default (512 KB) is too small for article pictures |

`ORIGIN` must match the URL in the browser exactly (scheme, host and port).
SvelteKit rejects form submissions from a different origin with 403. The client
stores no secrets: the login token is an httpOnly cookie set by the API.

## 4. Install and start the service

```
sudo cp deployment/wlkclient.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wlkclient
systemctl status wlkclient
journalctl -u wlkclient -f
```

Check it on the server itself:

```
curl -sI http://127.0.0.1:3000/login | head -1
```

Do not open ports 3000 or 8000 in the firewall; nginx publishes the site.

## 5. nginx

```
sudo cp deployment/nginx-wlkclient.conf /etc/nginx/sites-available/wlkclient
sudo sed -i 's/wlk\.example\.lan/your-server-name/g' /etc/nginx/sites-available/wlkclient
sudo ln -sf /etc/nginx/sites-available/wlkclient /etc/nginx/sites-enabled/wlkclient
sudo rm -f /etc/nginx/sites-enabled/default

# If the wlkserver copy of the same site is already enabled, disable it:
sudo rm -f /etc/nginx/sites-enabled/wlkserver

sudo nginx -t && sudo systemctl reload nginx
sudo ufw allow 443/tcp
```

Then `https://your-server-name/` is the client. `/api/` is the API, proxied
through the client. The TLS certificate is the one created for `wlkserver`
(`/etc/ssl/wlkserver/`); install `/etc/ssl/wlkserver/ca.pem` on every POS PC,
tablet and script host. Download it over plain HTTP, which works before the CA
is trusted: `curl -O http://your-server-name/wlkserver-ca.crt`. Renewal: rerun
`make_tls_cert.sh`, then `sudo systemctl reload nginx`.

The same config publishes `https://your-server-name/aktuelle-quittung` for the
phone at the counter. It has no login and is limited to the private address
ranges in the `location ^~ /aktuelle-quittung` block; adjust the `allow` lines
if your shop LAN uses a different range. Details:
`../wlkserver/docs/AKTUELLE_QUITTUNG.md`.

Camera barcode scanning only works in a secure context, i.e. over HTTPS with a
trusted certificate (or on `localhost`); otherwise the camera button is
disabled.

## 6. Print agent (each POS PC)

The print agent runs on the POS PC, not on the server, because the browser
cannot access the receipt printer. It listens on `127.0.0.1:9191` and is
described in `print-agent/README.md`.

Set `allowed_origins` in `print-agent/config.json` to the public site origin
(for example `https://wlk.example.lan`); otherwise the browser's print requests
are rejected with 403. Then install the user service from the `wlkclient`
checkout on that POS PC:

```
mkdir -p ~/.config/systemd/user
cp deployment/wlk-print-agent.service ~/.config/systemd/user/
# adjust the paths in the unit if the checkout is not ~/wlkclient
systemctl --user daemon-reload
systemctl --user enable --now wlk-print-agent.service
systemctl --user status wlk-print-agent.service
curl -s http://127.0.0.1:9191/health
```

`printAgentUrl` is compiled into the client from
`svelte-kit/src/lib/config.json` (default `http://127.0.0.1:9191`), so every
POS PC must run its own agent on that port. Rebuild the client after changing
it. For `mode: "device"` the POS user needs access to the serial device (`lp`
group or a udev rule), see `print-agent/README.md`. The optional customer
display uses `display_device`, `display_baudrate` and `display_width` in the
same file.

## Updating

From the `wlkclient` repository root:

```
cd ~/wlkclient
git pull
sudo systemctl stop wlkclient
sudo rsync -a --delete --exclude .git --exclude svelte-kit/node_modules \
    --exclude svelte-kit/build ./ /opt/wlkclient/
sudo chown -R wlkclient:wlkclient /opt/wlkclient
sudo -u wlkclient sh -c 'cd /opt/wlkclient/svelte-kit && /usr/local/bin/bun install && /usr/local/bin/bun run build'
sudo systemctl start wlkclient
```

A rebuild is required after every change to the client code or to
`svelte-kit/src/lib/config.json`; the service serves the files from `build/`.

## Troubleshooting

- **403 on login or other forms** — `ORIGIN` does not match the browser URL
  (scheme, host, port), or you are using HTTP instead of HTTPS.
- **502 "Der Server ist nicht erreichbar"** — `API_URL` is wrong or the
  wlkserver service is down; test with
  `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/tse/status`
  (401 means the API is running).
- **401 on `/api/...`** — the request went straight to uvicorn. It must be
  handled by the Bun server, which adds the bearer token.
- **Service fails with `bun: No such file or directory`** — `ExecStart` does not
  match `command -v bun`; create the symlink from step 0 or edit the unit.
- **`SIGILL` / "Illegal instruction" in
  `rolldown-binding.linux-x64-gnu.node`** — the CPU lacks AVX2/BMI2 and
  Rolldown is older than 1.2.19. Update the checkout and run `bun install` again
  (the lockfile pins 1.2.19), or build on a machine with a newer CPU. The Bun
  runtime itself is fine.
- **Printing fails** — the print agent is not running, or its
  `allowed_origins` does not contain the public origin. `GET /health` shows the
  active mode and target.
- **Camera button is disabled** — the page is not served over HTTPS with a
  trusted certificate.
