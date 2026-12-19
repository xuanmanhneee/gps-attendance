import type { DatabaseSync } from "node:sqlite";

export type JobKind = "units" | "user" | "class" | "session" | "cancel";
export interface SyncJob {
  id: number;
  kind: JobKind;
  key: string;
  payload: string;
  attempts: number;
  state: "PENDING" | "FAILED" | "SYNCED";
  error: string | null;
  retryAt: number;
  updatedAt: number;
}

// Mỗi lần sửa danh mục thay thế công việc cũ cùng khóa. id tăng để ACK cũ không xóa thay đổi mới.
export class SyncStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, key TEXT NOT NULL,
        payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'PENDING',
        error TEXT, retryAt INTEGER NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL DEFAULT (unixepoch()*1000),
        UNIQUE(kind,key));
      CREATE TABLE IF NOT EXISTS roster_history (
        id INTEGER PRIMARY KEY, classId INTEGER NOT NULL, code TEXT NOT NULL, action TEXT NOT NULL,
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE IF NOT EXISTS attendance_users(code TEXT PRIMARY KEY,user_id INTEGER NOT NULL,grants TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS locked_users (code TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS verification_queue (
        kind TEXT NOT NULL, ref TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY(kind,ref));
    `);
  }

  confirm(user: { code: string; userId: number; grants: unknown[] }) {
    this.db.prepare(
      "INSERT OR REPLACE INTO attendance_users(code,user_id,grants) VALUES (?,?,?)",
    ).run(user.code, user.userId, JSON.stringify(user.grants));
  }
  confirmed(code: string) {
    const row = this.db.prepare(
      "SELECT user_id,grants FROM attendance_users WHERE code=?",
    ).get(code) as { user_id: number; grants: string } | undefined;
    return row
      ? {
        code,
        userId: Number(row.user_id),
        grants: JSON.parse(String(row.grants)),
      }
      : null;
  }
  grants(code: string): unknown {
    const row = this.db.prepare(
      "SELECT COALESCE(u.attendance_grants,r.grants) AS attendance_grants FROM users u LEFT JOIN permission_roles r ON r.name=u.role WHERE u.code=?",
    ).get(code) as { attendance_grants: string | null } | undefined;
    return row?.attendance_grants
      ? JSON.parse(String(row.attendance_grants))
      : null;
  }
  installTriggers() {
    for (const event of ["INSERT", "UPDATE"]) {
      this.db.exec(`
        CREATE TRIGGER IF NOT EXISTS units_${event} AFTER ${event} ON units BEGIN
          INSERT OR REPLACE INTO sync_jobs(kind,key,payload) VALUES('units','all','{}');
        END;
        CREATE TRIGGER IF NOT EXISTS users_${event} AFTER ${event} ON users WHEN NEW.role <> 'admin' BEGIN
          INSERT OR REPLACE INTO sync_jobs(kind,key,payload) VALUES('user',NEW.code,
            json_object('code',NEW.code,'fullname',NEW.fullname,'role',NEW.role,'unitCode',NEW.unit_code));
        END;
      `);
    }
    for (const [event, row] of [["INSERT", "NEW"], ["DELETE", "OLD"]]) {
      this.db.exec(
        `CREATE TRIGGER IF NOT EXISTS enrollment_${event} AFTER ${event} ON enrollments BEGIN
        INSERT INTO roster_history(classId,code,action) VALUES(${row}.class_id,${row}.student_code,'${event}');
      END;`,
      );
    }
  }

  transaction<T>(write: () => T) {
    this.db.exec("SAVEPOINT lms_write");
    try {
      const value = write();
      this.db.exec("RELEASE lms_write");
      return value;
    } catch (error) {
      this.db.exec("ROLLBACK TO lms_write; RELEASE lms_write");
      throw error;
    }
  }

  enqueue(kind: JobKind, key: string, payload: unknown) {
    this.db.prepare(
      "INSERT OR REPLACE INTO sync_jobs(kind,key,payload) VALUES(?,?,?)",
    ).run(kind, key, JSON.stringify(payload));
  }
  jobs() {
    return this.db.prepare(
      "SELECT * FROM sync_jobs WHERE state <> 'SYNCED' ORDER BY id",
    ).all() as unknown as SyncJob[];
  }
  get(kind: JobKind, key: string) {
    return this.db.prepare("SELECT * FROM sync_jobs WHERE kind=? AND key=?")
      .get(kind, key) as unknown as SyncJob | undefined;
  }
  finish(id: number, error: string | null, retry = false) {
    const now = Date.now();
    this.db.prepare(
      `UPDATE sync_jobs SET state=?,error=?,attempts=attempts+1,updatedAt=?,
      retryAt=?+min(300000,2000*(1 << min(8,attempts))) WHERE id=?`,
    )
      .run(
        !error ? "SYNCED" : retry ? "PENDING" : "FAILED",
        error,
        now,
        now,
        id,
      );
  }
  retry(id: number) {
    return this.db.prepare(
      "UPDATE sync_jobs SET retryAt=0,state='PENDING' WHERE id=? AND state<>'SYNCED'",
    ).run(id).changes;
  }
  history(classId: number) {
    return this.db.prepare(
      "SELECT * FROM roster_history WHERE classId=? ORDER BY id DESC",
    ).all(classId);
  }
  review() {
    return this.db.prepare(
      "SELECT kind,ref FROM verification_queue ORDER BY kind,ref",
    ).all();
  }
}
