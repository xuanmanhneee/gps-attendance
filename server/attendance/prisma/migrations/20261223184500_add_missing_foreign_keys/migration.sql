-- Bổ sung 2 khóa ngoại còn thiếu cho các cột quan hệ số nguyên tham chiếu users(id).
-- Các cột *_id dạng chuỗi/UUID/đa hình khác (google_id, device_id, queue_id,
-- external_id, entity_id, request_id, family_id, app_attest_key_id, event_id)
-- không phải khóa ngoại tới bảng nội bộ.

ALTER TABLE "tags"
ADD CONSTRAINT "tags_owner_id_fkey"
FOREIGN KEY ("owner_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "device_binding_requests"
ADD CONSTRAINT "device_binding_requests_pending_user_id_fkey"
FOREIGN KEY ("pending_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
