# Server copy (browse-only)

A read-only copy of the archive runs on the CTV test server (AWS, eu-west-1), next to the CTV Templater.

- **Pages:** https://archive.54-246-1-240.sslip.io/ (shared login, username `archive`, password in `deploy/.secrets`, git-ignored)
- **Replays:** https://replay.54-246-1-240.sslip.io/, used by the pages only.
- **Browse-only:** no Celtra keys on the server, so Sync details is off. Recording needs Chrome and runs only on the master copy.

The master copy is the Mac that records. The server holds a copy of its catalog and current recordings, refreshed by hand.

## Why two hostnames and a cookie

The app needs pages and replays on different origins (see [Why two hosts](../docs/ARCHITECTURE.md#why-two-hosts)). On a laptop these are `127.0.0.1` and `localhost`. On the server they are `archive.` and `replay.` under one parent domain, set with `PAGE_ORIGIN` and `REPLAY_ORIGIN`.

The page host asks for the login, then sets a `celtra_gate` cookie on the parent domain. The replay host only answers requests carrying that cookie, so replays are private too, without a second login inside the phone frame.

## Deploy

```bash
deploy/deploy.sh --data /path/to/master/archive   # code, catalog and current recordings
deploy/deploy.sh                                  # code only
deploy/deploy.sh --new-password                   # new login and cookie
```

The script:

1. Creates a `celtra` user and `/opt/celtra/app` on the server.
2. Copies the code, and with `--data` a backup of the catalog (SQLite backup API) and the current recordings. `history/`, `failed/` and `next/` stay on the master.
3. Installs packages, writes `/opt/celtra/app.env`, and runs `celtra-archive.service` on `127.0.0.1:4320`.
4. Writes `/etc/caddy/sites/celtra-archive.caddy` and reloads Caddy, which gets HTTPS certificates itself.

Settings, with defaults: `SERVER_IP=54.246.1.240`, `SSH_KEY=~/.ssh/ctv-templater_ed25519`, `DOMAIN=<ip with dashes>.sslip.io`.

SSH to the server is only allowed from one IP address (`ssh_cidr` in the CTV Templater's Terraform). If SSH times out, that address has changed.

## Things to know

- **It shares the CTV Templater's server.** Destroying that server takes this copy down too. The master copy is not affected.
- **No one watches it.** Logs: `ssh -i ~/.ssh/ctv-templater_ed25519 ec2-user@54.246.1.240 sudo journalctl -u celtra-archive -n 50`.
- **Client work.** Share the login only inside Mobkoi.
