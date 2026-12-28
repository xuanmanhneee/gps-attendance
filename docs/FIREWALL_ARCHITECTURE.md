# Kiến trúc Tường lửa Defense in Depth (4 Lớp)

Tài liệu triển khai thực tế cho cụm **3 host Linux native / NVMe** của hệ thống **GPS Smart Attendance DLU**.

## 1. Tổng quan 4 lớp & Tệp cấu hình tương ứng
| Lớp | Mục tiêu | Tệp sẵn có trong repo |
|---|---|---|
| **Lớp 1 — Edge / WAF** | Chặn DDoS/bot/path scan (`/.env`, `/wp-admin`, `/api-docs`), TLS 1.2/1.3, NAT-safe rate limit | `infra/docker/nginx/firewall-edge.conf` |
| **Lớp 2 — Host Firewall** | `ufw` Default Deny + khóa `DOCKER-USER` (chặn Docker bypass `ufw`), SSH key-only từ VPN | `infra/scripts/security/setup-host-firewall.sh` |
| **Lớp 3 — Phân vùng mạng Docker** | Cô lập `edge_net`, `data_net (internal: true)`, `cdc_net (internal: true)`, `monitoring_net (internal: true)` | `infra/docker/compose/docker-compose.kafka.prod.yml` |
| **Lớp 4 — L7 App & Giám sát** | Security Headers (`main.ts`), tắt Swagger prod, Redis `DeviceRateLimitGuard`, `fail2ban`, cảnh báo 403/429/5xx | `infra/docker/fail2ban/gps-attendance-nginx.conf`, `infra/monitoring/alerts/cdc-alerts.yml` |

## 2. Quy tắc cổng Host Firewall (Default Deny Incoming)
- **Tất cả host:** `22/tcp` (chỉ `ADMIN_CIDR` / VPN, tắt SSH password login).
- **Edge / Load Balancer:** `80/tcp` (redirect), `443/tcp` (khuyến nghị chỉ nhận từ dải IP Cloudflare/WAF để ẩn Origin IP).
- **DB Host (PostgreSQL):** `5432/tcp` chỉ từ `INTERNAL_SUBNET`.
- **Redis Host:** `6379/tcp` chỉ từ `INTERNAL_SUBNET` (kèm `redis.prod.conf` + `--requirepass`).
- **Kafka (×3) / Debezium (×2):** `9092–9093/tcp` chỉ `INTERNAL_SUBNET`; `:8083` chỉ `ADMIN_CIDR` (không publish public).
- **Monitoring:** `9090` (Prometheus) & `3000` (Grafana) chỉ `ADMIN_CIDR`; `9308` (`kafka-exporter`) chỉ `INTERNAL_SUBNET`.

## 3. Phân vùng mạng Docker
- **`edge_net`**: `load-balancer` + `backend-api` (×3).
- **`data_net` (`internal: true`)**: `backend-api`, `backend-worker`, `postgres`, `redis`, `redis-cache`.
- **`cdc_net` (`internal: true`)**: `postgres`, `kafka` (×3), `kafka-connect` (×2), `backend-worker` — **`backend-api` không tham gia mạng này** nên dù API bị xâm nhập cũng không chạm trực tiếp được tới Kafka hay Debezium `:8083`.
- **`monitoring_net` (`internal: true`)**: `kafka-exporter` (chỉ bind `127.0.0.1:9308`), Prometheus.

## 4. Quy trình triển khai & Kiểm chứng `nmap`
```bash
# Bước 1: Kiểm thử dry-run trước khi áp rule trên từng host
ROLE=edge ADMIN_CIDR=10.10.0.0/16 INTERNAL_SUBNET=10.0.1.0/24 \
  ./infra/scripts/security/setup-host-firewall.sh --dry-run

# Bước 2: Áp rule thật (sau khi chắc chắn ADMIN_CIDR đúng IP VPN/bạn đang SSH)
ROLE=edge ADMIN_CIDR=10.10.0.0/16 INTERNAL_SUBNET=10.0.1.0/24 \
  sudo ./infra/scripts/security/setup-host-firewall.sh --apply

# Bước 3: Quét từ mạng bên ngoài để xác nhận CHỈ thấy 80/443
nmap -Pn -p 22,80,443,3000,5432,6379,8083,9090,9092,9093,9308 <PUBLIC_IP>
```
**Tiêu chí đạt:** từ Internet chỉ thấy `80/tcp` và `443/tcp` ở trạng thái `open`; mọi cổng `5432`, `6379`, `8083`, `9090`, `9092`, `9093`, `9308` đều `filtered`/`closed`, và luồng `check-in → PostgreSQL → Debezium → Kafka → Worker` vẫn chạy `LAG = 0`.
