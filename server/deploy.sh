#!/usr/bin/env bash
# One-command deploy for a fresh Ubuntu/Debian VPS.
#
#   ssh root@your-server
#   bash deploy.sh
#
# Installs Node 22, copies the app to /srv/sawari, sets up a systemd service and
# Caddy for automatic HTTPS. Safe to re-run: it restarts rather than duplicating.
set -euo pipefail

DOMAIN="${DOMAIN:-api.sawarisindh.pk}"
OPERATOR_PHONE="${OPERATOR_PHONE:-}"
APP_DIR="/srv/sawari"

echo "==> Sawari Sindh deploy"
echo "    domain:   $DOMAIN"
echo "    app dir:  $APP_DIR"
if [ -z "$OPERATOR_PHONE" ]; then
  read -rp "    Operator ka mobile number (03xx xxxxxxx): " OPERATOR_PHONE
fi

# --- Node 22 ---------------------------------------------------------------
if ! command -v node >/dev/null || [ "$(node -v | cut -c2-3)" -lt 22 ]; then
  echo "==> Installing Node 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

# --- App files -------------------------------------------------------------
echo "==> Copying files"
mkdir -p "$APP_DIR"
rsync -a --delete \
  --exclude data --exclude node_modules \
  ./ "$APP_DIR/"

# --- Service ---------------------------------------------------------------
echo "==> systemd service"
cat > /etc/systemd/system/sawari.service <<UNIT
[Unit]
Description=Sawari Sindh API
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
ExecStart=$(command -v node) $APP_DIR/index.mjs
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=OPERATOR_PHONE=$OPERATOR_PHONE
Restart=always
RestartSec=3
User=www-data
Group=www-data

[Install]
WantedBy=multi-user.target
UNIT

mkdir -p "$APP_DIR/data"
chown -R www-data:www-data "$APP_DIR"
systemctl daemon-reload
systemctl enable sawari
systemctl restart sawari

# --- Caddy (automatic HTTPS) -----------------------------------------------
if ! command -v caddy >/dev/null; then
  echo "==> Installing Caddy"
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    | tee /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi

cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
    encode gzip
    reverse_proxy localhost:3000
}
CADDY
systemctl reload caddy || systemctl restart caddy

# --- Firewall --------------------------------------------------------------
if command -v ufw >/dev/null; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp  >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
fi

echo
echo "==> Done"
sleep 2
curl -fsS "http://localhost:3000/api/health" && echo
echo
echo "Ab DNS mein $DOMAIN ko is server ke IP par point karein."
echo "Phir: https://$DOMAIN/api/health"
echo
echo "APK upload:  scp Sawari-Sindh-1.4.apk root@server:$APP_DIR/public/"
