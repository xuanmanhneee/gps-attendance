# Quy chuẩn Event Kafka (Event Contracts)

Nguồn định nghĩa TypeScript dùng chung: `packages/shared/src/types/attendance/attendance-events.types.ts`.

## 1. Danh sách Topic

| Topic | Mục đích | Dev (`create-topics.sh`) | Production HA khuyến nghị |
|---|---|---|---|
| `attendance.events` | Sự kiện nghiệp vụ điểm danh chính | 3 partitions, RF=1 | Theo benchmark, RF=3, `min.insync.replicas=2` |
| `attendance.audit` | Lịch sử & nhật ký kiểm toán | 3 partitions, RF=1 | RF=3, `min.insync.replicas=2` |
| `attendance.notifications` | Thông báo đẩy / cảnh báo vắng | 3 partitions, RF=1 | RF=3, `min.insync.replicas=2` |
| `attendance.analytics` | Thống kê & read model | 3 partitions, RF=1 | RF=3, `min.insync.replicas=2` |
| `attendance.dlq` | Dead Letter Topic cho event lỗi | 3 partitions, RF=1 | RF=3, retention dài để điều tra |

## 2. Event Envelope chuẩn (`eventVersion: 1`)

```json
{
  "eventId": "uuid",
  "eventType": "AttendanceCheckedIn",
  "eventVersion": 1,
  "aggregateType": "attendance",
  "aggregateId": "attendance-id",
  "sessionId": 123,
  "userId": 456,
  "occurredAt": "2026-12-27T10:00:00.000Z",
  "payload": {
    "attemptQueueId": "uuid",
    "status": "present",
    "deviceId": "device-id",
    "distanceMeters": 12.4,
    "reasons": []
  }
}
```

### Ràng buộc bảo mật
- **Không** đưa JWT, refresh token, mật khẩu, CSRF token hoặc PII không cần thiết vào `payload`.
- Partition key dùng `buildAttendancePartitionKey(sessionId, userId)` (`"${sessionId}:${userId}"` hoặc `"session:${sessionId}"` nếu cấp phiên) để bảo toàn thứ tự theo sinh viên/phiên.

## 3. Idempotency phía Consumer

Mỗi consumer phải thực hiện đúng thứ tự:
1. Đọc event và kiểm tra `eventVersion`.
2. Mở PostgreSQL transaction: kiểm tra/ghi `processed_events(event_id, consumer_group)` **cùng transaction** với nghiệp vụ chính.
3. Nếu đã tồn tại `event_id` cho consumer group đó → bỏ qua an toàn.
4. Chỉ **commit Kafka offset** sau khi transaction PostgreSQL đã commit thành công.
5. Vượt số lần retry → đẩy nguyên envelope kèm lý do lỗi sang `attendance.dlq`.
