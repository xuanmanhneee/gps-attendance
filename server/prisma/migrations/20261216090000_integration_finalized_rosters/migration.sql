-- Phiên đã chốt trước khi có cơ chế phục hồi không cần lên lịch ghi lại.
UPDATE attendance_sessions AS s
SET flushed_at = finalized_at,
    roster_user_ids = COALESCE(
      (SELECT jsonb_agg(r.user_id ORDER BY r.user_id)
       FROM attendance_records AS r WHERE r.session_id = s.id), '[]'::jsonb)
WHERE finalized_at IS NOT NULL AND flushed_at IS NULL;
