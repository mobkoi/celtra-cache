#!/usr/bin/env bash
# Put a browse-only copy of the archive on a server that already runs Caddy
# (the CTV test server). Pages and replays get two hostnames under one parent
# domain. Pages ask for a shared login and then set a cookie that the replay
# host checks, so both are private. Sync is off: no Celtra keys go to the server.
#
#   deploy/deploy.sh --data /path/to/archive   code, plus that folder's catalog and recordings
#   deploy/deploy.sh                           code only
#   deploy/deploy.sh --new-password            also make a new login and cookie
set -euo pipefail
cd "$(dirname "$0")"

IP="${SERVER_IP:-54.246.1.240}"
KEY="${SSH_KEY:-$HOME/.ssh/ctv-templater_ed25519}"
DOMAIN="${DOMAIN:-${IP//./-}.sslip.io}"
PAGE_HOST="archive.$DOMAIN"
REPLAY_HOST="replay.$DOMAIN"
USERNAME=archive
SECRETS=.secrets
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 "ec2-user@$IP")
RSYNC_SSH="ssh -i $KEY -o StrictHostKeyChecking=accept-new"

DATA="" NEWPW=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --data) DATA="$(cd "$2" && pwd)"; shift 2 ;;
    --new-password) NEWPW=1; shift ;;
    *) echo "Unknown option $1"; exit 2 ;;
  esac
done

# Shared login and cookie token, kept locally in deploy/.secrets (git-ignored).
rand() { python3 -c "import secrets; a='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; print(''.join(secrets.choice(a) for _ in range($1)))"; }
if [[ ! -f "$SECRETS" || -n "$NEWPW" ]]; then
  printf 'ARCHIVE_USERNAME=%s\nARCHIVE_PASSWORD=%s\nARCHIVE_GATE=%s\n' "$USERNAME" "$(rand 16)" "$(rand 40)" > "$SECRETS"
  chmod 600 "$SECRETS"
fi
# shellcheck disable=SC1090
source "$SECRETS"

echo "Preparing the server…"
"${SSH[@]}" bash -s <<'REMOTE'
set -euo pipefail
id celtra >/dev/null 2>&1 || sudo useradd --system --home-dir /opt/celtra --shell /sbin/nologin celtra
sudo mkdir -p /opt/celtra/app /opt/celtra/app/data /opt/celtra/app/captures /etc/caddy/sites
sudo chown -R celtra:celtra /opt/celtra
sudo chmod 750 /opt/celtra
REMOTE

echo "Copying the code…"
rsync -az --delete -e "$RSYNC_SSH" --rsync-path="sudo -u celtra rsync" \
  --exclude .git --exclude node_modules --exclude data --exclude captures --exclude .env \
  --exclude deploy/.secrets --exclude launchd \
  ../ "ec2-user@$IP:/opt/celtra/app/"

if [[ -n "$DATA" ]]; then
  echo "Copying the catalog and recordings from $DATA…"
  TMP=$(mktemp -d)
  # SQLite backup API: safe while the local app is running (WAL mode).
  (cd .. && node -e "require('better-sqlite3')(process.argv[1], { readonly: true }).backup(process.argv[2]).then(() => {})" "$DATA/data/catalog.sqlite" "$TMP/catalog.sqlite")
  rsync -az -e "$RSYNC_SSH" --rsync-path="sudo -u celtra rsync" "$TMP/catalog.sqlite" "ec2-user@$IP:/opt/celtra/catalog.sqlite.new"
  rm -rf "$TMP"
  # Current copies only: history/, failed/ and next/ stay on the master.
  rsync -az --delete -e "$RSYNC_SSH" --rsync-path="sudo -u celtra rsync" \
    --exclude history --exclude failed --exclude next \
    "$DATA/captures/" "ec2-user@$IP:/opt/celtra/app/captures/"
fi

echo "Installing packages and starting…"
HASH=$("${SSH[@]}" "/usr/local/bin/caddy hash-password --plaintext '$ARCHIVE_PASSWORD'")
"${SSH[@]}" "PAGE_HOST=$PAGE_HOST REPLAY_HOST=$REPLAY_HOST DOMAIN=$DOMAIN USERNAME=$ARCHIVE_USERNAME GATE=$ARCHIVE_GATE HASH='$HASH' bash -s" <<'REMOTE'
set -euo pipefail
sudo -u celtra env PATH=/usr/local/bin:/usr/bin:/bin HOME=/opt/celtra PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
  bash -c 'cd /opt/celtra/app && npm ci --omit=dev --no-audit --no-fund'
sudo tee /opt/celtra/app.env >/dev/null <<ENV
PORT=4320
LISTEN_HOST=127.0.0.1
PAGE_ORIGIN=https://$PAGE_HOST
REPLAY_ORIGIN=https://$REPLAY_HOST
ENV
sudo cp /opt/celtra/app/deploy/celtra-archive.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl stop celtra-archive 2>/dev/null || true
if sudo test -f /opt/celtra/catalog.sqlite.new; then
  sudo -u celtra bash -c 'cd /opt/celtra/app/data && rm -f catalog.sqlite-wal catalog.sqlite-shm && mv /opt/celtra/catalog.sqlite.new catalog.sqlite'
fi
sudo systemctl enable --now celtra-archive

# Caddy: the login runs first, then the cookie is set (route keeps that order).
sudo tee /etc/caddy/sites/celtra-archive.caddy >/dev/null <<CADDY
$PAGE_HOST {
	route {
		basic_auth {
			$USERNAME $HASH
		}
		header Set-Cookie "celtra_gate=$GATE; Domain=$DOMAIN; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax"
		reverse_proxy 127.0.0.1:4320
	}
}
$REPLAY_HOST {
	@gate header_regexp Cookie (^|;\s*)celtra_gate=$GATE(;|\$)
	handle @gate {
		reverse_proxy 127.0.0.1:4320
	}
	respond "Open the archive first." 403
}
CADDY
grep -q '^import /etc/caddy/sites/\*.caddy' /etc/caddy/Caddyfile || echo 'import /etc/caddy/sites/*.caddy' | sudo tee -a /etc/caddy/Caddyfile >/dev/null
sudo /usr/local/bin/caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
sudo systemctl reload caddy
REMOTE

echo "Checking it responds…"
for _ in $(seq 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -u "$ARCHIVE_USERNAME:$ARCHIVE_PASSWORD" "https://$PAGE_HOST/" || true)
  if [[ "$code" == "200" ]]; then
    echo "Live: https://$PAGE_HOST/  (username $ARCHIVE_USERNAME, password in deploy/.secrets)"
    exit 0
  fi
  sleep 5
done
echo "No answer from https://$PAGE_HOST yet. Check: ssh -i $KEY ec2-user@$IP sudo journalctl -u celtra-archive -u caddy -n 50"
exit 1
