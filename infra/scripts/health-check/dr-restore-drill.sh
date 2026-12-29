#!/usr/bin/env bash
# Diễn tập Backup / Restore (DR Drill) trên database tạm tách biệt và đo thời gian RTO thực tế.
# Mặc định chạy ở chế độ --dry-run để tuyệt đối không tác động nhầm tới DB vận hành.
#
# Cách dùng:
#   # Xem trước lệnh:
#   SOURCE_PG_URL=postgresql://... TARGET_PG_URL=postgresql://.../dr_drill_tmp \
#     bash infra/scripts/health-check/dr-restore-drill.sh
#
#   # Chạy thật vào DB tạm tách biệt:
#   SOURCE_PG_URL=postgresql://... TARGET_PG_URL=postgresql://.../dr_drill_tmp \
#     bash infra/scripts/health-check/dr-restore-drill.sh --execute
set -euo pipefail

MODE="dry-run"
if [[ "${1:-}" == "--execute" ]]; then
  MODE="execute"
fi

SOURCE_PG_URL="${SOURCE_PG_URL:?Bắt buộc đặt SOURCE_PG_URL}"
TARGET_PG_URL="${TARGET_PG_URL:?Bắt buộc đặt TARGET_PG_URL (phải là database tạm tách biệt)}"
BACKUP_FILE="${BACKUP_FILE:-/tmp/gps-attendance-dr-drill-$(date -u +%Y%m%dT%H%M%SZ).dump}"

if [[ "$SOURCE_PG_URL" == "$TARGET_PG_URL" ]]; then
  echo "REFUSED: TARGET_PG_URL phải khác SOURCE_PG_URL để tránh ghi đè dữ liệu gốc." >&2
  exit 1
fi

echo "=== DR Restore Drill (mode=${MODE}) ==="
echo "backup_file=${BACKUP_FILE}"

if [[ "$MODE" != "execute" ]]; then
  echo "[DRY-RUN] 1. pg_dump --format=custom --no-owner --no-acl --file=${BACKUP_FILE} \$SOURCE_PG_URL"
  echo "[DRY-RUN] 2. pg_restore --clean --if-exists --no-owner --no-acl --dbname=\$TARGET_PG_URL ${BACKUP_FILE}"
  echo "[DRY-RUN] 3. Đối soát số dòng các bảng cốt lõi + ghi nhận RPO/RTO"
  exit 0
fi

dump_start="$(date +%s)"
pg_dump --format=custom --no-owner --no-acl --file="$BACKUP_FILE" "$SOURCE_PG_URL"
dump_end="$(date +%s)"
backup_size="$(du -h "$BACKUP_FILE" | awk '{print $1}')"

restore_start="$(date +%s)"
pg_restore --clean --if-exists --no-owner --no-acl --dbname="$TARGET_PG_URL" "$BACKUP_FILE"
restore_end="$(date +%s)"

probe_sql="SELECT
  (SELECT count(*) FROM attendance_records) AS attendance_records,
  (SELECT count(*) FROM attendance_attempts) AS attendance_attempts,
  (SELECT count(*) FROM outbox_events) AS outbox_events,
  (SELECT count(*) FROM processed_events) AS processed_events,
  (SELECT count(*) FROM audit_logs) AS audit_logs;"

src_counts="$(psql "$SOURCE_PG_URL" -t -A -c "$probe_sql")"
dst_counts="$(psql "$TARGET_PG_URL" -t -A -c "$probe_sql")"

echo "backup_size=${backup_size}"
echo "dump_duration_sec=$((dump_end - dump_start))"
echo "rto_restore_duration_sec=$((restore_end - restore_start))"
echo "source_counts=${src_counts}"
echo "target_counts=${dst_counts}"

if [[ "$src_counts" != "$dst_counts" ]]; then
  echo "DR_DRILL_RESULT=FAIL (row count mismatch)" >&2
  exit 1
fi
echo "DR_DRILL_RESULT=PASS"
