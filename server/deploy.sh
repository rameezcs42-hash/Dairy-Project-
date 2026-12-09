#!/usr/bin/env bash
# Sawari Sindh — one-command install for a fresh Ubuntu 22.04 / 24.04 VPS.
#
#   bash deploy.sh
#
# Installs Node 22, the app, a systemd service and Caddy with automatic HTTPS.
# Safe to re-run: it updates in place instead of duplicating anything.
#
# Environment (all optional except OPERATOR_PHONE, which it will ask for):
#   DOMAIN          domain pointing at this server (empty = HTTPS on the raw IP)
#   DUCKDNS_NAME    free DuckDNS subdomain label (e.g. sawari -> sawari.duckdns.org)
#   DUCKDNS_TOKEN   DuckDNS token for that subdomain
#   OPERATOR_PHONE  mobile number that becomes the operator account
#   REPO            git remote to pull from
#   BRANCH          branch to deploy
set -euo pipefail

DOMAIN="${DOMAIN:-}"
OPERATOR_PHONE="${OPERATOR_PHONE:-}"
REPO="${REPO:-https://github.com/rameezcs42-hash/Dairy-Project-.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="/srv/sawari"
NODE_MAJOR=22

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m!!  %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Root ke tor par chalayein: sudo bash deploy.sh"

say "Sawari Sindh deploy"
printf '    domain  : %s\n' "${DOMAIN:-<none — IP par HTTP>}"
printf '    repo    : %s (%s)\n' "$REPO" "$BRANCH"
printf '    app dir : %s\n' "$APP_DIR"

if [ -z "$OPERATOR_PHONE" ]; then
  read -rp "    Operator ka mobile number (03xx xxxxxxx): " OPERATOR_PHONE
fi
# Normalise 0300..., +92300..., 92300... to one form before storing it.
OPERATOR_PHONE="$(printf '%s' "$OPERATOR_PHONE" | tr -d ' -()' \
  | sed -e 's/^+92/0/' -e 's/^923/03/' -e 's/^0092/0/')"
case "$OPERATOR_PHONE" in
  03?????????) : ;;
  *) die "Mobile number 03 se shuru hone chahiye aur 11 digit ka hona chahiye (mila: '$OPERATOR_PHONE')" ;;
esac

# --- packages -------------------------------------------------------------
say "Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates git gnupg rsync ufw >/dev/null

# --- Node -----------------------------------------------------------------
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  say "Node $NODE_MAJOR install"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
say "Node $(node -v)"

# --- code -----------------------------------------------------------------
say "Code la rahe hain"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --depth=1 origin "$BRANCH"
  git -C "$APP_DIR" reset --hard "origin/$BRANCH"
else
  mkdir -p "$APP_DIR"
  git clone --depth=1 --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
# Only the server half is deployed; the APK is built elsewhere.
[ -f "$APP_DIR/server/index.mjs" ] || die "server/index.mjs nahin mila — galat branch?"

# The generated engine must exist and match the page. If it drifted, the phone
# and the server would calculate commission differently.
if [ ! -f "$APP_DIR/server/lib/engine.js" ]; then
  say "Engine generate kar rahe hain"
  ( cd "$APP_DIR" && node server/sync-engine.mjs )
fi

if [ -f "$APP_DIR/server/package.json" ]; then
  say "Dependencies"
  ( cd "$APP_DIR/server" && npm install --omit=dev --no-audit --no-fund >/dev/null 2>&1 || true )
fi

mkdir -p "$APP_DIR/server/data" "$APP_DIR/server/public"

# --- service --------------------------------------------------------------
say "systemd service"
NODE_BIN="$(command -v node)"
cat > /etc/systemd/system/sawari.service <<UNIT
[Unit]
Description=Sawari Sindh API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR/server
ExecStart=$NODE_BIN $APP_DIR/server/index.mjs
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=OPERATOR_PHONE=$OPERATOR_PHONE
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal
User=www-data
Group=www-data

[Install]
WantedBy=multi-user.target
UNIT

chown -R www-data:www-data "$APP_DIR"
chmod 750 "$APP_DIR/server/data"
systemctl daemon-reload
systemctl enable sawari >/dev/null 2>&1
systemctl restart sawari

# --- DuckDNS (optional free subdomain) -------------------------------------
# If DUCKDNS_NAME and DUCKDNS_TOKEN are set, point <name>.duckdns.org at this
# server first. duckdns.org is on the Public Suffix List, so the name gets its
# own certificate budget instead of sharing one with every other user - unlike
# sslip.io / nip.io, whose Let's Encrypt budget has been exhausted repeatedly.
if [ -n "${DUCKDNS_NAME:-}" ] && [ -n "${DUCKDNS_TOKEN:-}" ] && [ -z "$DOMAIN" ]; then
  say "DuckDNS: $DUCKDNS_NAME.duckdns.org"
  curl -fsS --max-time 10 \
    "https://www.duckdns.org/update?domains=$DUCKDNS_NAME&token=$DUCKDNS_TOKEN&ip=" >/dev/null \
    || say "DuckDNS update fail hui - token ya name check karein"
  DOMAIN="$DUCKDNS_NAME.duckdns.org"
fi

# --- HTTPS ----------------------------------------------------------------
# A domain is convenient, not required. Let's Encrypt issues certificates for a
# bare public IPv4 (shortlived profile, ~6 days, auto-renewed), so a fresh VPS
# can serve HTTPS the moment it boots. That matters because the app sets
# usesCleartextTraffic="false" - it will not talk to a plain http:// origin at
# all, so "no domain" must not mean "no HTTPS".
PUBLIC_IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"

if [ -z "$DOMAIN" ] && [ -n "$PUBLIC_IP" ]; then
  say "HTTPS via IP certificate (koi domain nahi)"
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https >/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
      | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
  fi
  mkdir -p /var/lib/caddy/.local/share/caddy
  cat > /etc/caddy/Caddyfile <<CADDY
# Serve the API over HTTPS on the raw IP. The shortlived profile is what
# Let's Encrypt requires for IP identifiers.
$PUBLIC_IP {
	tls {
		profile shortlived
	}
	encode gzip
	reverse_proxy localhost:3000
}
CADDY
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
  DOMAIN=""
fi

if [ -n "$DOMAIN" ]; then
  if ! command -v caddy >/dev/null; then
    say "Caddy install (automatic HTTPS)"
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https >/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
      | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
  fi
  cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode gzip
	reverse_proxy localhost:3000
}
CADDY
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
fi

# --- firewall -------------------------------------------------------------
if command -v ufw >/dev/null; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  ufw --force enable >/dev/null 2>&1 || true
fi

# --- verify ---------------------------------------------------------------
say "Health check"
ok=""
for _ in $(seq 1 25); do
  sleep 1
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
done
if [ -z "$ok" ]; then
  printf '\n'
  journalctl -u sawari -n 25 --no-pager || true
  die "Service jawab nahin de rahi. Upar ke log dekhein."
fi
curl -fsS http://127.0.0.1:3000/api/health; printf '\n'

if [ -n "$DOMAIN" ]; then
  PUBLIC="https://$DOMAIN"
elif [ -n "$PUBLIC_IP" ]; then
  PUBLIC="https://$PUBLIC_IP"   # IP certificate; Caddy renews it automatically
else
  PUBLIC="http://YOUR-SERVER-IP"  # could not reach the internet to learn the IP
fi

cat <<DONE

════════════════════════════════════════════════════════
 Sawari Sindh live hai

   $PUBLIC
   $PUBLIC/privacy.html
   $PUBLIC/api/health

 Operator account : $OPERATOR_PHONE
 APK upload       : scp Sawari-Sindh-1.4.apk root@server:$APP_DIR/server/public/
 Logs             : journalctl -u sawari -f
 Restart          : systemctl restart sawari
════════════════════════════════════════════════════════
DONE
