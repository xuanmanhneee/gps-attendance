BEGIN;
LOCK TABLE account_roles, roles IN ACCESS EXCLUSIVE MODE;
CREATE TABLE user_permissions (
 user_id INT PRIMARY KEY,
 source_id INT NOT NULL DEFAULT 1,
 permissions TEXT[] NOT NULL DEFAULT '{}',
 grants JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(grants)='array'),
 UNIQUE(source_id,user_id),
 FOREIGN KEY(source_id,user_id) REFERENCES users(source_id,id) ON UPDATE CASCADE ON DELETE CASCADE,
 CHECK (source_id=1 OR cardinality(permissions)=0)
);
WITH rights AS (
 SELECT a.user_id,r.permissions,r.grants FROM accounts a
 JOIN account_roles m ON a.id=m.account_id JOIN roles r ON r.id=m.role_id
)
INSERT INTO user_permissions(user_id, permissions, grants)
SELECT u.user_id,
 ARRAY(SELECT DISTINCT CASE p WHEN 'role.read' THEN 'permission.read'
 WHEN 'role.manage' THEN 'permission.manage' WHEN 'role.assign' THEN 'permission.assign' ELSE p END
 FROM rights r,unnest(r.permissions) p WHERE r.user_id=u.user_id),
 COALESCE((SELECT jsonb_agg(DISTINCT g) FROM rights r,jsonb_array_elements(r.grants) g WHERE r.user_id=u.user_id),'[]')
FROM rights u GROUP BY u.user_id;
ALTER TABLE role_audit RENAME TO permission_audit;
ALTER SEQUENCE role_audit_id_seq RENAME TO permission_audit_id_seq;
DROP TABLE account_roles,roles;
ALTER TABLE user_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY local_access ON user_permissions TO gps_attendance_local USING (source_id=1);
CREATE POLICY external_access ON user_permissions TO gps_attendance_core
 USING (source_id=current_setting('gps.source_id')::int AND source_id<>1);
GRANT SELECT,INSERT,UPDATE ON user_permissions TO gps_attendance_local,gps_attendance_core;
COMMIT;
