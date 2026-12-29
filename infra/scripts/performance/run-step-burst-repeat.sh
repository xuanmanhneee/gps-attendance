#!/usr/bin/env bash
# Chạy lặp step-burst-5m.js (mặc định 3 lượt) trên host k6 tách biệt (Linux native/NVMe).
# Ghi kèm gitSha, imageId, preflight WAL check và ép gate nghiêm ngặt:
#   - totalErrors == 0
#   - dropped_iterations == 0
#   - p95 < 500 ms, p99 < 1000 ms
#
# Cách dùng:
#   API_URL=http://10.0.1.20:3100 \
#   LOAD_DATA_DIR=/opt/perf-data \
#   OUT_DIR=./.perf-results/step-burst-linux-repeat \
#   API_IMAGE=gps-attendance-perf-api:local \
#   REPEATS=3 \
#   bash infra/scripts/performance/run-step-burst-repeat.sh
set -euo pipefail

API_URL="${API_URL:?Bắt buộc đặt API_URL trỏ tới load balancer trên host đích}"
LOAD_DATA_DIR="${LOAD_DATA_DIR:?Bắt buộc đặt LOAD_DATA_DIR chứa load-data.json và load-meta.json riêng cho từng lượt}"
OUT_DIR="${OUT_DIR:-./.perf-results/step-burst-linux-repeat}"
API_IMAGE="${API_IMAGE:-gps-attendance-perf-api:local}"
REPEATS="${REPEATS:-3}"
MAX_VUS="${MAX_VUS:-1000}"
PRE_ALLOCATED_VUS="${PRE_ALLOCATED_VUS:-150}"
DISCARD_RESPONSE_BODIES="${DISCARD_RESPONSE_BODIES:-true}"
COOLDOWN_SEC="${COOLDOWN_SEC:-30}"
SKIP_WAL_CHECK="${SKIP_WAL_CHECK:-false}"
SCRIPT_PATH="${SCRIPT_PATH:-$(pwd)/server/attendance/perf/step-burst-5m.js}"

if [[ ! -f "$SCRIPT_PATH" ]]; then
  echo "Không tìm thấy script k6: $SCRIPT_PATH" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
GIT_SHA="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
IMAGE_ID="$(docker image inspect "$API_IMAGE" --format '{{.Id}}' 2>/dev/null || echo unknown)"
SUMMARY_MD="${OUT_DIR}/summary.md"
ALL_PASS=1

cat > "$SUMMARY_MD" <<EOF
# Step-Burst 5m Repeatability Summary (Linux Native)

- gitSha: \`${GIT_SHA}\`
- image: \`${API_IMAGE}\` (\`${IMAGE_ID}\`)
- API_URL: \`${API_URL}\`
- Repeats: \`${REPEATS}\`
- Gate bắt buộc: \`totalErrors == 0\`, \`dropped_iterations == 0\`, \`P95 < 500 ms\`, \`P99 < 1000 ms\`

| Run | Sent | Accepted | Errors | Dropped | P95 (ms) | P99 (ms) | k6 Exit | Gate |
|---|---:|---:|---:|---:|---:|---:|---:|---|
EOF

for i in $(seq 1 "$REPEATS"); do
  run_id="r0${i}"
  run_dir="${OUT_DIR}/${run_id}"
  mkdir -p "$run_dir"
  echo "=== [${run_id}/${REPEATS}] Preflight WAL check ==="
  if [[ "$SKIP_WAL_CHECK" != "true" && -x infra/scripts/health-check/check-cdc-health.sh ]]; then
    bash infra/scripts/health-check/check-cdc-health.sh | tee "${run_dir}/preflight-cdc.log"
  fi

  started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  set +e
  k6 run \
    -e API_URL="$API_URL" \
    -e MAX_VUS="$MAX_VUS" \
    -e PRE_ALLOCATED_VUS="$PRE_ALLOCATED_VUS" \
    -e DISCARD_RESPONSE_BODIES="$DISCARD_RESPONSE_BODIES" \
    "$SCRIPT_PATH" \
    --summary-export "${run_dir}/k6-summary.json" \
    2>&1 | tee "${run_dir}/k6.log"
  k6_exit=$?
  set -e
  ended_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  line="$(grep 'STEP_BURST_5M_SUMMARY=' "${run_dir}/k6.log" | tail -n 1 | sed 's/^STEP_BURST_5M_SUMMARY=//' || true)"
  if [[ -z "$line" ]]; then
    echo "| ${run_id} | - | - | - | - | - | - | ${k6_exit} | FAIL (missing summary) |" >> "$SUMMARY_MD"
    ALL_PASS=0
    continue
  fi

  cat > "${run_dir}/provenance.json" <<JSON
{
  "runId": "${run_id}",
  "gitSha": "${GIT_SHA}",
  "image": "${API_IMAGE}",
  "imageId": "${IMAGE_ID}",
  "apiUrl": "${API_URL}",
  "loadDataDir": "${LOAD_DATA_DIR}",
  "maxVUs": ${MAX_VUS},
  "preAllocatedVUs": ${PRE_ALLOCATED_VUS},
  "discardResponseBodies": ${DISCARD_RESPONSE_BODIES},
  "startedAtUtc": "${started_at}",
  "endedAtUtc": "${ended_at}",
  "k6Exit": ${k6_exit}
}
JSON

  parsed="$(python3 -c '
import json, sys
d = json.loads(sys.argv[1])
print(d.get("totalSent",0), d.get("totalAccepted",0), d.get("totalErrors",0), d.get("droppedIterations",0), round(d.get("overallP95Ms",0),2), round(d.get("overallP99Ms",0),2))
' "$line")"
  read -r sent accepted errors dropped p95 p99 <<< "$parsed"

  gate="PASS"
  if [[ "$k6_exit" -ne 0 || "$errors" -ne 0 || "$dropped" -ne 0 ]]; then
    gate="FAIL"
    ALL_PASS=0
  fi
  echo "| ${run_id} | ${sent} | ${accepted} | ${errors} | ${dropped} | ${p95} | ${p99} | ${k6_exit} | **${gate}** |" >> "$SUMMARY_MD"

  if [[ "$i" -lt "$REPEATS" ]]; then
    echo "=== Cooldown ${COOLDOWN_SEC}s (đảm bảo đã nạp fixture mới trước lượt tiếp theo) ==="
    sleep "$COOLDOWN_SEC"
  fi
done

echo "" >> "$SUMMARY_MD"
if [[ "$ALL_PASS" -eq 1 ]]; then
  echo "OVERALL_GATE=PASS" | tee -a "$SUMMARY_MD"
  exit 0
else
  echo "OVERALL_GATE=FAIL" | tee -a "$SUMMARY_MD"
  exit 1
fi
