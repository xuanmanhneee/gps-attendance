#!/usr/bin/env bash
# Kiểm tra tổng hợp CDC Production (Linux native):
# 1) Trạng thái Debezium connector & task
# 2) Replication slot PostgreSQL (active + dung lượng WAL retained)
# 3) Kafka consumer group lag
# Tùy chọn gửi cảnh báo webhook qua ALERT_WEBHOOK_URL khi WARNING/CRITICAL.
set -euo pipefail

CONNECT_URL="${CONNECT_URL:-http://127.0.0.1:8083}"
CONNECTOR_NAME="${CONNECTOR_NAME:-gps-attendance-outbox-connector}"
PG_URL="${PG_URL:-}"
PG_CONTAINER="${PG_CONTAINER:-gps-attendance-perf-postgres-1}"
PG_USER="${PG_USER:-perf}"
PG_DB="${PG_DB:-gps_attendance_loadtest}"
SLOT_NAME="${SLOT_NAME:-debezium_attendance_outbox}"
WARN_MB="${WARN_MB:-512}"
CRIT_MB="${CRIT_MB:-1024}"
KAFKA_CONTAINER="${KAFKA_CONTAINER:-gps_attendance_kafka}"
KAFKA_BOOTSTRAP="${KAFKA_BOOTSTRAP:-127.0.0.1:9092}"
CONSUMER_GROUP="${CONSUMER_GROUP:-attendance-evidence-consumer}"
LAG_WARN="${LAG_WARN:-500}"
LAG_CRIT="${LAG_CRIT:-5000}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"

STATUS=0
MESSAGES=()

notify() {
  local level="$1"
  local msg="$2"
  echo "[$level] $msg"
  MESSAGES+=("[$level] $msg")
}

# 1. Kiểm tra Debezium Connector
if conn_json="$(curl -sf --max-time 5 "${CONNECT_URL}/connectors/${CONNECTOR_NAME}/status")"; then
  if ! echo "$conn_json" | grep -q '"state":"RUNNING"'; then
    notify "CRITICAL" "Connector ${CONNECTOR_NAME} is not RUNNING: ${conn_json}"
    STATUS=2
  elif echo "$conn_json" | grep -qE '"state":"(FAILED|PAUSED|UNASSIGNED)"'; then
    notify "CRITICAL" "Connector ${CONNECTOR_NAME} has non-RUNNING task: ${conn_json}"
    STATUS=2
  else
    echo "[OK] Connector ${CONNECTOR_NAME} and tasks are RUNNING"
  fi
else
  notify "CRITICAL" "Cannot reach Kafka Connect at ${CONNECT_URL}"
  STATUS=2
fi

# 2. Kiểm tra PostgreSQL replication slot & WAL retained
SQL="SELECT slot_name, active, COALESCE(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn), 0)::bigint FROM pg_replication_slots WHERE slot_name = '${SLOT_NAME}';"
if [[ -n "$PG_URL" ]]; then
  row="$(psql "$PG_URL" -t -A -F '|' -c "$SQL" 2>/dev/null || true)"
else
  row="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -t -A -F '|' -c "$SQL" 2>/dev/null || true)"
fi

if [[ -z "$row" ]]; then
  notify "CRITICAL" "Replication slot ${SLOT_NAME} missing"
  STATUS=2
else
  IFS='|' read -r _slot active bytes <<< "$row"
  mb=$(( bytes / 1024 / 1024 ))
  if [[ "$active" != "t" ]]; then
    notify "CRITICAL" "Replication slot ${SLOT_NAME} is inactive (retained=${mb}MB)"
    STATUS=2
  elif (( mb >= CRIT_MB )); then
    notify "CRITICAL" "Replication slot ${SLOT_NAME} WAL retained=${mb}MB >= ${CRIT_MB}MB"
    STATUS=2
  elif (( mb >= WARN_MB )); then
    notify "WARNING" "Replication slot ${SLOT_NAME} WAL retained=${mb}MB >= ${WARN_MB}MB"
    (( STATUS < 1 )) && STATUS=1
  else
    echo "[OK] Replication slot ${SLOT_NAME} active=t retained=${mb}MB"
  fi
fi

# 3. Kiểm tra Kafka Consumer Group Lag
lag_out="$(docker exec "$KAFKA_CONTAINER" /opt/kafka/bin/kafka-consumer-groups.sh \
  --bootstrap-server "$KAFKA_BOOTSTRAP" \
  --describe --group "$CONSUMER_GROUP" 2>/dev/null || true)"

total_lag=0
parsed_any=0
while read -r line; do
  [[ "$line" == GROUP* || -z "$line" ]] && continue
  lag="$(echo "$line" | awk '{print $6}')"
  if [[ "$lag" =~ ^[0-9]+$ ]]; then
    total_lag=$(( total_lag + lag ))
    parsed_any=1
  fi
done <<< "$lag_out"

if (( parsed_any == 0 )); then
  notify "WARNING" "Could not parse consumer lag for group ${CONSUMER_GROUP}"
  (( STATUS < 1 )) && STATUS=1
elif (( total_lag >= LAG_CRIT )); then
  notify "CRITICAL" "Consumer group ${CONSUMER_GROUP} total lag=${total_lag} >= ${LAG_CRIT}"
  STATUS=2
elif (( total_lag >= LAG_WARN )); then
  notify "WARNING" "Consumer group ${CONSUMER_GROUP} total lag=${total_lag} >= ${LAG_WARN}"
  (( STATUS < 1 )) && STATUS=1
else
  echo "[OK] Consumer group ${CONSUMER_GROUP} total lag=${total_lag}"
fi

# Gửi webhook cảnh báo nếu được cấu hình
if (( STATUS > 0 )) && [[ -n "$ALERT_WEBHOOK_URL" ]]; then
  joined="$(printf '%s\\n' "${MESSAGES[@]}")"
  curl -sf --max-time 5 -X POST -H 'Content-Type: application/json' \
    -d "{\"text\":\"GPS Attendance CDC Alert (exit=${STATUS}):\\n${joined}\"}" \
    "$ALERT_WEBHOOK_URL" >/dev/null || true
fi

exit "$STATUS"
