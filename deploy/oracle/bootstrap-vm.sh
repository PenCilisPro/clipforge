#!/usr/bin/env bash
# One-time setup for a fresh Oracle Cloud Ubuntu 22.04/24.04 VM (arm64 or x86).
# Run on the VM as the default `ubuntu` user:  bash bootstrap-vm.sh
#
# What it does: installs Docker + compose plugin, opens 80/443 in the image's
# own iptables (OCI Ubuntu images REJECT everything but 22 by default, on top
# of the VCN security list), and clones the repo. It does not touch secrets.
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/PenCilisPro/clipforge.git}"
APP_DIR="${APP_DIR:-$HOME/clipforge}"

echo "==> Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
fi

echo "==> Host firewall: allow 80/443 (keep 22; never open 6379)"
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    # Insert before Oracle's default REJECT rule.
    sudo iptables -I INPUT 6 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
  fi
done
sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
sudo apt-get install -y iptables-persistent >/dev/null
sudo netfilter-persistent save

echo "==> Swap (2 GB) as OOM insurance for ffmpeg spikes"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> Unattended security updates"
sudo apt-get install -y unattended-upgrades >/dev/null

echo "==> Repo"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone "$REPO_URL" "$APP_DIR"
fi

cat <<EOF

Done. Next:
  1. Log out and back in (docker group).
  2. cd $APP_DIR/deploy/oracle && cp .env.example .env && chmod 600 .env
  3. Fill .env with the values from Northflank.
  4. docker compose up -d --build        (add --profile frontend if needed)
  5. curl -s https://\$API_DOMAIN/api/health
EOF
