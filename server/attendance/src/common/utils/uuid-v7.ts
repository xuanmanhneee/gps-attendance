import { randomBytes } from 'node:crypto';

let lastTimestampMs = 0;
let lastSeq = 0;

/**
 * Sinh UUIDv7 (RFC 9562) sắp xếp theo thời gian (48-bit Unix epoch ms ở đầu).
 * Dùng cho queueId / source_key của các bảng append-heavy (attendance_history_events,
 * audit_logs, device_integrity_checks) nhằm giảm phân mảnh B-tree so với UUIDv4 ngẫu nhiên.
 * Tương thích 100% định dạng UUID chuẩn với dữ liệu UUIDv4 cũ trong PostgreSQL.
 */
export function generateUuidV7(nowMs: number = Date.now()): string {
  const bytes = randomBytes(16);

  // Bảo đảm thứ tự tăng dần ngay cả khi nhiều ID được sinh trong cùng 1 millisecond.
  let ts = Math.max(0, Math.floor(nowMs));
  if (ts === lastTimestampMs) {
    lastSeq = (lastSeq + 1) & 0x0fff;
    if (lastSeq === 0) {
      ts += 1;
      lastTimestampMs = ts;
    }
  } else if (ts > lastTimestampMs) {
    lastTimestampMs = ts;
    lastSeq = ((bytes[6] & 0x0f) << 8) | bytes[7];
  } else {
    ts = lastTimestampMs;
    lastSeq = (lastSeq + 1) & 0x0fff;
  }

  // 48-bit timestamp (big-endian)
  bytes[0] = Math.floor(ts / 0x10000000000) & 0xff;
  bytes[1] = Math.floor(ts / 0x100000000) & 0xff;
  bytes[2] = Math.floor(ts / 0x1000000) & 0xff;
  bytes[3] = Math.floor(ts / 0x10000) & 0xff;
  bytes[4] = Math.floor(ts / 0x100) & 0xff;
  bytes[5] = ts & 0xff;

  // Version 7 (0111) + 12-bit sequence (rand_a)
  bytes[6] = 0x70 | ((lastSeq >> 8) & 0x0f);
  bytes[7] = lastSeq & 0xff;

  // Variant RFC 4122/9562 (10xx)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
