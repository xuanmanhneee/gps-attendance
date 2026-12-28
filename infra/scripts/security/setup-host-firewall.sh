#!/usr/bin/env bash
# Thiết lập Host Firewall (Lớp 2 - ufw + DOCKER-USER) theo mô hình Defense in Depth.
# MẶC ĐỊNH chạy ở chế độ --dry-run (chỉ in lệnh, KHÔNG thay đổi rule thật) để tránh tự khóa SSH.
#
# Cách dùng trên Linux host:
#   ROLE=edge ADMIN_CIDR=10.10.0.0/16 INTERNAL_SUBNET=10.0.1.0/24 ./setup-host-firewall.sh --dry-run
#   ROLE=edge ADMIN_CIDR=10.10.0.0/16 INTERNAL_SUBNET=10.0.1.0/24 sudo ./setup-host-firewall.sh --apply
#
# Các ROLE hỗ trợ: edge | db | redis | kafka | monitoring
set -euo pipefail

ROLE="${ROLE:-}"
ADMIN_CIDR="${ADMIN_CIDR:-}"
INTERNAL_SUBNET="${INTERNAL_SUBNET:-10.0.1.0/24}"
SSH_PORT="${SSH_PORT:-22}"
MODE="${1:---dry-run}"

if [[ -z "$ROLE" || -z "$ADMIN_CIDR" ]]; then
  echo "Usage: ROLE=<edge|db|redis|kafka|monitoring> ADMIN_CIDR=<ip/cidr> [INTERNAL_SUBNET=10.0.1.0/24] [SSH_PORT=22] $0 [--dry-run|--apply]"
  exit 1
fi

run() {
  if [[ "$MODE" == "--apply" ]]; then
    echo "[APPLY] $*"
    "$@"
  else
    echo "[DRY-RUN] $*"
  fi
}

echo "=== Firewall plan: ROLE=${ROLE}, ADMIN_CIDR=${ADMIN_CIDR}, INTERNAL_SUBNET=${INTERNAL_SUBNET}, MODE=${MODE} ==="

run ufw default deny incoming
run ufw default allow outgoing

# SSH chỉ mở từ VPN / Bastion / Admin CIDR
run ufw allow from "$ADMIN_CIDR" to any port "$SSH_PORT" proto tcp comment 'SSH admin/VPN only'

case "$ROLE" in
  edge)
    run ufw allow 80/tcp comment 'HTTP redirect to HTTPS'
    run ufw allow 443/tcp comment 'HTTPS API/Web (khuyen nghi siet theo dai IP Cloudflare/WAF)'
    ;;
  db)
    run ufw allow from "$INTERNAL_SUBNET" to any port 5432 proto tcp comment 'PostgreSQL internal subnet only'
    ;;
  redis)
    run ufw allow from "$INTERNAL_SUBNET" to any port 6379 proto tcp comment 'Redis internal subnet only'
    ;;
  kafka)
    run ufw allow from "$INTERNAL_SUBNET" to any port 9092:9093 proto tcp comment 'Kafka KRaft/SASL_SSL internal only'
    run ufw allow from "$ADMIN_CIDR" to any port 8083 proto tcp comment 'Debezium Connect REST API admin only'
    ;;
  monitoring)
    run ufw allow from "$ADMIN_CIDR" to any port 9090 proto tcp comment 'Prometheus admin only'
    run ufw allow from "$ADMIN_CIDR" to any port 3000 proto tcp comment 'Grafana admin only'
    run ufw allow from "$INTERNAL_SUBNET" to any port 9308 proto tcp comment 'Kafka exporter internal only'
    ;;
  *)
    echo "Unknown ROLE: $ROLE (expected: edge|db|redis|kafka|monitoring)"
    exit 1
    ;;
esac

# Chặn Docker publish port bypass ufw qua chain DOCKER-USER (giữ nguyên kết nối ESTABLISHED/RELATED)
for port in 5432 6379 9092 9093 8083 9090 9308; do
  run iptables -I DOCKER-USER -p tcp --dport "$port" ! -s "$INTERNAL_SUBNET" -j DROP
done
for admin_port in 8083 9090 3000; do
  run iptables -I DOCKER-USER -p tcp --dport "$admin_port" -s "$ADMIN_CIDR" -j ACCEPT
done
run iptables -I DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT

if [[ "$MODE" == "--apply" ]]; then
  ufw --force enable
  ufw status verbose
else
  echo "=== Dry-run complete. Re-run with --apply on the target Linux host after verifying ADMIN_CIDR. ==="
fi
