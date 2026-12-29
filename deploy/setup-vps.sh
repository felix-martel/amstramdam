#!/usr/bin/env bash
set -euo pipefail

# One-time bootstrap script for an OVHcloud VPS (Ubuntu 24.04 or Debian 12).
# Run as root or with sudo: sudo bash setup-vps.sh

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root (e.g. sudo bash $0)" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo "==> Installing prerequisites"
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker Engine and Compose plugin"
  curl -fsSL https://get.docker.com | sh
fi

systemctl enable --now docker

echo "==> Configuring UFW firewall (SSH, HTTP, HTTPS/HTTP3)"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> Creating deploy user and /opt/amstramdam"
if ! id -u deploy >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash deploy
fi
usermod -aG docker deploy

install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

install -d -m 755 -o deploy -g deploy /opt/amstramdam

if [[ ! -f /opt/amstramdam/.env ]]; then
  SECRET_KEY="$(openssl rand -hex 32)"
  cat > /opt/amstramdam/.env <<EOF
DOMAIN=amstramdam.com
SECRET_KEY=${SECRET_KEY}
ALLOWED_ORIGINS=https://amstramdam.com
EDITOR_ACCESS_KEY=
EDITOR_COMMIT_KEY=
EOF
  chown deploy:deploy /opt/amstramdam/.env
  chmod 600 /opt/amstramdam/.env
  echo "==> Generated /opt/amstramdam/.env with a random SECRET_KEY"
else
  echo "==> Keeping existing /opt/amstramdam/.env"
fi

echo
echo "VPS bootstrap complete."
echo "Next: add your GitHub Actions deploy public key to /home/deploy/.ssh/authorized_keys"
