-- Chuẩn hóa cấp bị lệch từ các lần đổi cha trước đây, giữ nguyên quan hệ và thành viên.
WITH RECURSIVE hierarchy AS (
  SELECT id, 0 AS depth FROM units WHERE parent_id IS NULL
  UNION ALL
  SELECT child.id, parent.depth + 1
  FROM units child JOIN hierarchy parent ON child.parent_id = parent.id
)
UPDATE units u SET level = h.depth
FROM hierarchy h WHERE u.id = h.id AND u.level <> h.depth;
