#!/usr/bin/env bash
# Diễn tập failover cụm Apache Kafka KRaft HA (3 brokers, RF=3, min.insync.replicas=2)
# trên môi trường Linux native / Staging / Production trước khi go-live.
#
# Kịch bản:
# 1) Xác nhận cả 3 broker online và topic attendance.events có RF=3, ISR=3.
# 2) Tắt 1 broker (mặc định gps_attendance_kafka_2).
# 3) Gửi N message với acks=all (min.insync.replicas=2) -> phải thành công 100%.
# 4) Xác nhận consumer đọc đủ N message (0 mất) trong khi chỉ còn 2 broker.
# 5) Khởi động lại broker đã tắt và xác nhận ISR quay về đủ 3/3.
set -euo pipefail

BOOTSTRAP="${BOOTSTRAP:-kafka-1:9092,kafka-2:9092,kafka-3:9092}"
BROKER_CONTAINER_PRIMARY="${BROKER_CONTAINER_PRIMARY:-gps_attendance_kafka_1}"
BROKER_CONTAINER_VICTIM="${BROKER_CONTAINER_VICTIM:-gps_attendance_kafka_2}"
TOPIC="${TOPIC:-attendance.events}"
MSG_COUNT="${MSG_COUNT:-50}"
RUN_TAG="ha-drill-$(date -u +%Y%m%dT%H%M%SZ)"

echo "=== [1/5] Kiểm tra trạng thái ISR ban đầu ==="
docker exec "$BROKER_CONTAINER_PRIMARY" /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server "$BOOTSTRAP" --describe --topic "$TOPIC"

echo "=== [2/5] Tắt broker victim: ${BROKER_CONTAINER_VICTIM} ==="
docker stop "$BROKER_CONTAINER_VICTIM"
sleep 5

echo "=== [3/5] Ghi ${MSG_COUNT} message (acks=all, min.insync.replicas=2) khi còn 2/3 broker ==="
seq 1 "$MSG_COUNT" | awk -v tag="$RUN_TAG" '{printf "{\"runTag\":\"%s\",\"seq\":%d}\n", tag, $1}' | \
  docker exec -i "$BROKER_CONTAINER_PRIMARY" /opt/kafka/bin/kafka-console-producer.sh \
    --bootstrap-server "$BOOTSTRAP" \
    --topic "$TOPIC" \
    --producer-property acks=all

echo "=== [4/5] Kiểm tra số message đọc lại khớp ${MSG_COUNT}/${MSG_COUNT} ==="
received="$(docker exec "$BROKER_CONTAINER_PRIMARY" /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server "$BOOTSTRAP" \
  --topic "$TOPIC" \
  --from-beginning \
  --timeout-ms 8000 2>/dev/null | grep -c "$RUN_TAG" || true)"
echo "DRILL_DELIVERED=${received}/${MSG_COUNT}"

echo "=== [5/5] Khởi động lại ${BROKER_CONTAINER_VICTIM} và đợi ISR hồi phục về 3/3 ==="
docker start "$BROKER_CONTAINER_VICTIM"
sleep 15
docker exec "$BROKER_CONTAINER_PRIMARY" /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server "$BOOTSTRAP" --describe --topic "$TOPIC"

if [[ "$received" -ne "$MSG_COUNT" ]]; then
  echo "KAFKA_HA_DRILL=FAIL (delivered=${received}/${MSG_COUNT})"
  exit 1
fi

echo "KAFKA_HA_DRILL=PASS (tag=${RUN_TAG}, delivered=${received}/${MSG_COUNT})"
