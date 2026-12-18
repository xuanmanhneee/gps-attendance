BEGIN;
-- Giữ mã ngoài đã cấp để không làm mất phạm vi của quyền cũ.
UPDATE attendance_sources SET code='local' WHERE id=1 AND code='standalone'
  AND NOT EXISTS (SELECT FROM attendance_sources WHERE code='local');
DROP TRIGGER standalone_target ON units;
DROP TRIGGER standalone_target ON attendance_sessions;
DROP FUNCTION standalone_target();
CREATE FUNCTION local_target() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_id = 1 AND NEW.external_id IS NULL THEN
    NEW.external_id := 'local:' || NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER local_target BEFORE INSERT ON units FOR EACH ROW EXECUTE FUNCTION local_target();
CREATE TRIGGER local_target BEFORE INSERT ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION local_target();
COMMIT;
