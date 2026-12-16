BEGIN;
LOCK TABLE registered_devices IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE registered_devices ADD COLUMN candidate BOOLEAN NOT NULL DEFAULT false;

-- Không tự chọn chủ khi có nhiều liên kết đã được duyệt hoặc chặn.
DO $$ BEGIN
  IF EXISTS (SELECT user_id FROM registered_devices WHERE reset_at IS NULL AND trust_status <> 'UNVERIFIED' GROUP BY user_id HAVING count(*)>1)
    OR EXISTS (SELECT fingerprint FROM registered_devices WHERE reset_at IS NULL AND fingerprint IS NOT NULL AND trust_status <> 'UNVERIFIED' GROUP BY fingerprint HAVING count(*)>1)
  THEN RAISE EXCEPTION 'Resolve conflicting trusted or blocked device owners before migration';
  END IF;
END $$;

-- Giữ liên kết tin cậy/chặn, tiếp theo ưu tiên lần đăng ký đầu tiên.
WITH ranked AS (
  SELECT id,
    row_number() OVER (PARTITION BY user_id ORDER BY (trust_status <> 'UNVERIFIED') DESC, first_seen_at,id) AS by_user,
    row_number() OVER (PARTITION BY fingerprint,CASE WHEN fingerprint IS NULL THEN id END ORDER BY (trust_status <> 'UNVERIFIED') DESC,first_seen_at,id) AS by_key
  FROM registered_devices WHERE reset_at IS NULL
)
UPDATE registered_devices SET reset_at=CURRENT_TIMESTAMP,approved=false
WHERE id IN (SELECT id FROM ranked WHERE by_user>1 OR by_key>1);

UPDATE device_requests SET status='CANCELLED',resolved_at=CURRENT_TIMESTAMP,
  decision_note='Liên kết đã thay đổi khi chuyển sang một máy cho mỗi tài khoản'
WHERE status='PENDING' AND (previous_id IS NOT NULL OR target_id IN (SELECT id FROM registered_devices WHERE reset_at IS NOT NULL));

CREATE UNIQUE INDEX device_active_owner ON registered_devices(user_id) WHERE reset_at IS NULL AND NOT candidate;
CREATE UNIQUE INDEX device_active_fingerprint ON registered_devices(fingerprint) WHERE reset_at IS NULL AND NOT candidate;
CREATE UNIQUE INDEX device_pending_swap ON registered_devices(user_id) WHERE reset_at IS NULL AND candidate;
ALTER TABLE registered_devices ADD CONSTRAINT device_candidate_unverified CHECK (NOT candidate OR (trust_status='UNVERIFIED' AND NOT approved));
COMMIT;
