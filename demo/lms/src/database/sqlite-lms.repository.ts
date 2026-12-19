import { presets } from "../admin/default-roles.ts";
import { SyncStore } from "./sync-store.ts";
import { DatabaseSync } from "node:sqlite";

import type {
  CreateLmsClassInput,
  CreateLmsNotificationInput,
  CreateLmsSessionInput,
  ILmsRepository,
  LmsAcademicTerm,
  LmsAccount,
  LmsBuilding,
  LmsCampus,
  LmsClass,
  LmsClassGrade,
  LmsCourse,
  LmsNotification,
  LmsNotificationType,
  LmsPermissionRole,
  LmsRoom,
  LmsSession,
  LmsTimetableSlot,
  LmsUnit,
  LmsUser,
  SaveLmsTimetableSlotInput,
  UpdateLmsClassInput,
  UpdateLmsUserInput,
} from "./lms.repository.ts";

export class SqliteLmsRepository implements ILmsRepository {
  readonly sync: SyncStore;
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS permission_roles (
        name TEXT PRIMARY KEY,
        normalized_name TEXT NOT NULL UNIQUE,
        grants TEXT NOT NULL CHECK(json_valid(grants))
      );
      CREATE TABLE IF NOT EXISTS units (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        parent_code TEXT,
        level INTEGER NOT NULL DEFAULT 0,
        unit_type TEXT NOT NULL DEFAULT 'cohort_class'
      );
      CREATE TABLE IF NOT EXISTS users (
        code TEXT PRIMARY KEY,
        fullname TEXT NOT NULL,
        role TEXT NOT NULL,
        unit_code TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        date_of_birth TEXT,
        gender TEXT,
        address TEXT,
        program_name TEXT,
        cohort TEXT,
        study_mode TEXT
      );
      CREATE TABLE IF NOT EXISTS accounts (
        username TEXT PRIMARY KEY,
        password_hash TEXT NOT NULL,
        user_code TEXT UNIQUE NOT NULL
      );
      CREATE TABLE IF NOT EXISTS campuses (
        id INTEGER PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS buildings (
        id INTEGER PRIMARY KEY,
        campus_id INTEGER,
        campus TEXT NOT NULL DEFAULT 'Đại học Đà Lạt',
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        radius INTEGER NOT NULL DEFAULT 100,
        active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        building_id INTEGER NOT NULL,
        floor TEXT,
        capacity INTEGER,
        active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS academic_terms (
        id INTEGER PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        academic_year TEXT NOT NULL,
        semester INTEGER NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS courses (
        id INTEGER PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        credits INTEGER NOT NULL DEFAULT 3,
        total_periods INTEGER NOT NULL DEFAULT 45,
        unit_code TEXT,
        active INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS classes (
        id INTEGER PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        lecturer_code TEXT NOT NULL,
        course_code TEXT,
        term_id INTEGER,
        room_id INTEGER,
        capacity INTEGER DEFAULT 60
      );
      CREATE TABLE IF NOT EXISTS enrollments (
        class_id INTEGER NOT NULL,
        student_code TEXT NOT NULL,
        PRIMARY KEY (class_id, student_code)
      );
      CREATE TABLE IF NOT EXISTS timetable_slots (
        id INTEGER PRIMARY KEY,
        class_id INTEGER NOT NULL,
        day_of_week INTEGER NOT NULL,
        scheduled_date TEXT,
        start_minute INTEGER NOT NULL,
        end_minute INTEGER NOT NULL,
        periods INTEGER NOT NULL DEFAULT 3,
        room_id INTEGER
      );
      CREATE TABLE IF NOT EXISTS lms_notifications (
        id INTEGER PRIMARY KEY,
        student_code TEXT NOT NULL,
        class_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        absent_periods INTEGER NOT NULL,
        total_periods INTEGER NOT NULL,
        absent_rate REAL NOT NULL,
        email_to TEXT,
        email_status TEXT NOT NULL,
        read_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS class_grades (
        class_id INTEGER NOT NULL,
        student_code TEXT NOT NULL,
        attendance_score REAL,
        midterm_score REAL,
        final_exam_score REAL,
        final_score REAL,
        letter_grade TEXT,
        note TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (class_id, student_code)
      );
      CREATE TABLE IF NOT EXISTS lms_sessions (
        id INTEGER PRIMARY KEY,
        external_id TEXT UNIQUE NOT NULL,
        class_id INTEGER,
        title TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        radius REAL NOT NULL,
        open_at TEXT NOT NULL,
        close_at TEXT NOT NULL,
        periods INTEGER NOT NULL DEFAULT 3,
        created_at TEXT NOT NULL
      );
    `);

    this.ensureColumn("units", "level", "INTEGER NOT NULL DEFAULT 0");
    this.ensureColumn(
      "units",
      "unit_type",
      "TEXT NOT NULL DEFAULT 'cohort_class'",
    );
    this.ensureColumn("users", "attendance_grants", "TEXT");
    this.ensureColumn("users", "email", "TEXT");
    this.ensureColumn("users", "phone", "TEXT");
    this.ensureColumn("users", "date_of_birth", "TEXT");
    this.ensureColumn("users", "gender", "TEXT");
    this.ensureColumn("users", "address", "TEXT");
    this.ensureColumn("users", "program_name", "TEXT");
    this.ensureColumn("users", "cohort", "TEXT");
    this.ensureColumn("users", "study_mode", "TEXT");

    this.ensureColumn("buildings", "campus_id", "INTEGER");
    if (!this.hasColumn("buildings", "radius")) {
      this.db.exec(`
        BEGIN;
        ALTER TABLE buildings ADD COLUMN campus TEXT NOT NULL DEFAULT 'Đại học Đà Lạt';
        ALTER TABLE buildings ADD COLUMN radius INTEGER NOT NULL DEFAULT 100;
        ALTER TABLE buildings ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
        UPDATE buildings SET radius = 300 WHERE code = 'GPS-TEST';
        COMMIT;
      `);
    }

    this.ensureColumn("classes", "course_code", "TEXT");
    this.ensureColumn("classes", "term_id", "INTEGER");
    this.ensureColumn("classes", "room_id", "INTEGER");
    this.ensureColumn("classes", "capacity", "INTEGER DEFAULT 60");
    this.ensureColumn(
      "courses",
      "total_periods",
      "INTEGER NOT NULL DEFAULT 45",
    );
    this.ensureColumn(
      "timetable_slots",
      "periods",
      "INTEGER NOT NULL DEFAULT 3",
    );
    this.ensureColumn("lms_sessions", "periods", "INTEGER NOT NULL DEFAULT 3");

    this.allowGeneralSessions();
    this.sync = new SyncStore(this.db);
    this.ensureColumn("lms_sessions", "organizer_code", "TEXT");
    this.ensureColumn("lms_sessions", "participants", "TEXT");
    this.sync.transaction(() => {
      if (!this.hasColumn("lms_sessions", "building_id")) {
        this.db.exec(`
          ALTER TABLE lms_sessions ADD COLUMN building_id INTEGER;
          UPDATE lms_sessions SET building_id = (
            SELECT json_extract(payload, '$.session.buildingId')
            FROM sync_jobs WHERE kind='session' AND key=lms_sessions.external_id
          );
        `);
      }
      if (!this.hasColumn("class_grades", "verified")) {
        this.db.exec(`
          ALTER TABLE class_grades ADD COLUMN verified INTEGER NOT NULL DEFAULT 1;
          UPDATE class_grades SET verified=0;
          INSERT OR IGNORE INTO verification_queue SELECT 'grade',class_id||':'||student_code,
            json_object('attendance',attendance_score,'midterm',midterm_score,'exam',final_exam_score,'final',final_score,'letter',letter_grade,'note',note)
            FROM class_grades;
        `);
      }
      if (!this.hasColumn("lms_notifications", "verified")) {
        this.db.exec(`
          ALTER TABLE lms_notifications ADD COLUMN verified INTEGER NOT NULL DEFAULT 1;
          UPDATE lms_notifications SET verified=0 WHERE type <> 'ATTENDANCE_OPENED';
          INSERT OR IGNORE INTO verification_queue SELECT 'notification',CAST(id AS TEXT),message FROM lms_notifications WHERE verified=0;
        `);
      }
    });
  }

  private hasColumn(table: string, column: string): boolean {
    return Boolean(
      this.db.prepare(
        `SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`,
      ).get(column),
    );
  }

  private ensureColumn(
    table: string,
    column: string,
    definition: string,
  ): void {
    if (!this.hasColumn(table, column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  listRoles(): LmsPermissionRole[] {
    const rows = this.db.prepare(
      "SELECT name,grants FROM permission_roles ORDER BY rowid",
    ).all() as { name: string; grants: string }[];
    return rows.map(({ name, grants }) => ({
      name,
      grants: JSON.parse(grants),
    }));
  }
  createRole({ name, grants }: LmsPermissionRole) {
    return Number(
      this.db.prepare(
        "INSERT INTO permission_roles (name,normalized_name,grants) VALUES (?,?,?) ON CONFLICT(normalized_name) DO NOTHING",
      ).run(name, name.toLowerCase(), JSON.stringify(grants)).changes,
    ) > 0;
  }
  seed(): void {
    for (const [name, grants] of Object.entries(presets)) {
      this.createRole({ name, grants });
    }
    // Không khôi phục sinh viên đã rút khỏi lớp khi khởi động lại.
    if (this.db.prepare("SELECT 1 FROM users LIMIT 1").get()) return;
    this.db.exec(`
      INSERT OR IGNORE INTO units (code, name, parent_code, level, unit_type) VALUES
        ('DLU', 'Đại học Đà Lạt', NULL, 0, 'school'),
        ('CNTT', 'Khoa Công nghệ Thông tin', 'DLU', 1, 'faculty'),
        ('QTKD', 'Khoa Quản trị Kinh doanh', 'DLU', 1, 'faculty'),
        ('NN', 'Khoa Ngoại ngữ', 'DLU', 1, 'faculty'),
        ('CNTT-K47', 'CNTT K47', 'CNTT', 2, 'cohort_class'),
        ('CNTT-K48', 'CNTT K48', 'CNTT', 2, 'cohort_class'),
        ('QTKD-K47', 'QTKD K47', 'QTKD', 2, 'cohort_class'),
        ('NN-K47', 'Ngoại ngữ K47', 'NN', 2, 'cohort_class');

      INSERT OR IGNORE INTO campuses (id, code, name) VALUES
        (1, 'CS1', 'Đại học Đà Lạt');

      INSERT OR IGNORE INTO buildings (id, campus_id, campus, code, name, latitude, longitude, radius, active) VALUES
        (1, 1, 'Đại học Đà Lạt', 'A', 'Tòa A — Cơ sở chính', 11.9404, 108.4583, 100, 1),
        (2, 1, 'Đại học Đà Lạt', 'B', 'Tòa B — Khu giảng đường', 11.9412, 108.4591, 100, 1),
        (3, 1, 'Đại học Đà Lạt', 'GPS-TEST', 'Điểm test GPS — sai số khoảng 132 m', 11.951604996184374, 108.43791111196973, 300, 1);

      UPDATE buildings SET campus_id = 1 WHERE campus_id IS NULL AND campus = 'Đại học Đà Lạt';

      INSERT OR IGNORE INTO rooms (id, code, name, building_id, floor, capacity, active) VALUES
        (1, 'A101', 'Phòng A101', 1, 'Tầng 1', 60, 1),
        (2, 'A202', 'Phòng A202', 1, 'Tầng 2', 80, 1),
        (3, 'B105', 'Phòng máy B105', 2, 'Tầng 1', 45, 1),
        (4, 'B201', 'Giảng đường B201', 2, 'Tầng 2', 120, 1);

      INSERT OR IGNORE INTO academic_terms (id, code, name, academic_year, semester, start_date, end_date) VALUES
        (1, '2026-2027-HK1', 'Học kỳ 1 năm học 2026-2027', '2026-2027', 1, '2026-09-01', '2027-01-15'),
        (2, '2026-2027-HK2', 'Học kỳ 2 năm học 2026-2027', '2026-2027', 2, '2027-02-01', '2027-06-15');

      INSERT OR IGNORE INTO courses (id, code, name, credits, total_periods, unit_code, active) VALUES
        (1, 'INT101', 'Nhập môn lập trình', 3, 45, 'CNTT', 1),
        (2, 'WEB201', 'Phát triển ứng dụng Web', 3, 45, 'CNTT', 1),
        (3, 'DBS202', 'Cơ sở dữ liệu', 3, 45, 'CNTT', 1),
        (4, 'MOB301', 'Phát triển ứng dụng di động', 3, 45, 'CNTT', 1),
        (5, 'SWE302', 'Công nghệ phần mềm', 3, 45, 'CNTT', 1),
        (6, 'NET203', 'Mạng máy tính', 3, 45, 'CNTT', 1),
        (7, 'SEC303', 'An toàn thông tin', 3, 45, 'CNTT', 1),
        (8, 'AI401', 'Nhập môn trí tuệ nhân tạo', 3, 45, 'CNTT', 1),
        (9, 'MKT201', 'Marketing căn bản', 3, 45, 'QTKD', 1),
        (10, 'BUS101', 'Quản trị học', 2, 30, 'QTKD', 1),
        (11, 'ENG101', 'Tiếng Anh học thuật', 2, 30, 'NN', 1),
        (12, 'ENG201', 'Kỹ năng giao tiếp', 2, 30, 'NN', 1);

      INSERT OR IGNORE INTO users (code, fullname, role, unit_code, email, cohort, study_mode) VALUES
        ('ADMIN', 'Quản trị LMS', 'admin', 'DLU', 'admin@dlu.edu.vn', NULL, NULL),
        ('GV001', 'Nguyễn Văn An', 'lecturer', 'CNTT', 'gv001@dlu.edu.vn', NULL, NULL),
        ('GV002', 'Trần Thị Mai', 'lecturer', 'QTKD', 'gv002@dlu.edu.vn', NULL, NULL),
        ('GV003', 'Lê Hoàng Nam', 'lecturer', 'NN', 'gv003@dlu.edu.vn', NULL, NULL),
        ('SV001', 'Trần Minh Anh', 'student', 'CNTT-K47', 'sv001@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV002', 'Lê Quốc Bình', 'student', 'CNTT-K47', 'sv002@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV003', 'Nguyễn Hoài Phương', 'student', 'CNTT-K47', 'sv003@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV004', 'Phạm Gia Hân', 'student', 'CNTT-K47', 'sv004@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV005', 'Võ Thành Đạt', 'student', 'CNTT-K47', 'sv005@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV006', 'Đỗ Khánh Linh', 'student', 'CNTT-K47', 'sv006@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV007', 'Bùi Minh Khang', 'student', 'CNTT-K48', 'sv007@dlu.edu.vn', 'K48', 'Chính quy'),
        ('SV008', 'Hoàng Ngọc Anh', 'student', 'CNTT-K48', 'sv008@dlu.edu.vn', 'K48', 'Chính quy'),
        ('SV009', 'Dương Quốc Bảo', 'student', 'CNTT-K48', 'sv009@dlu.edu.vn', 'K48', 'Chính quy'),
        ('SV010', 'Trương Mỹ Duyên', 'student', 'CNTT-K48', 'sv010@dlu.edu.vn', 'K48', 'Chính quy'),
        ('SV011', 'Hồ Nhật Minh', 'student', 'CNTT-K48', 'sv011@dlu.edu.vn', 'K48', 'Chính quy'),
        ('SV012', 'Lý Thu Trang', 'student', 'CNTT-K48', 'sv012@dlu.edu.vn', 'K48', 'Chính quy'),
        ('SV013', 'Nguyễn Đức Huy', 'student', 'QTKD-K47', 'sv013@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV014', 'Trần Ngọc Mai', 'student', 'QTKD-K47', 'sv014@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV015', 'Phan Tuấn Kiệt', 'student', 'QTKD-K47', 'sv015@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV016', 'Lâm Bảo Trân', 'student', 'QTKD-K47', 'sv016@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV017', 'Đặng Minh Thư', 'student', 'NN-K47', 'sv017@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV018', 'Vũ Hoàng Long', 'student', 'NN-K47', 'sv018@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV019', 'Tạ Ngọc Hân', 'student', 'NN-K47', 'sv019@dlu.edu.vn', 'K47', 'Chính quy'),
        ('SV020', 'Mai Anh Tuấn', 'student', 'NN-K47', 'sv020@dlu.edu.vn', 'K47', 'Chính quy');
      UPDATE users SET role = 'lecturer' WHERE role = 'organizer';
      UPDATE users SET role = 'student' WHERE role = 'participant';

      INSERT OR IGNORE INTO accounts VALUES
        ('admin', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'ADMIN'),
        ('gv001', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'GV001'),
        ('gv002', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'GV002'),
        ('gv003', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'GV003'),
        ('sv001', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV001'),
        ('sv002', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV002'),
        ('sv003', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV003'),
        ('sv004', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV004'),
        ('sv005', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV005'),
        ('sv006', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV006'),
        ('sv007', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV007'),
        ('sv008', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV008'),
        ('sv009', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV009'),
        ('sv010', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV010'),
        ('sv011', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV011'),
        ('sv012', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV012'),
        ('sv013', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV013'),
        ('sv014', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV014'),
        ('sv015', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV015'),
        ('sv016', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV016'),
        ('sv017', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV017'),
        ('sv018', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV018'),
        ('sv019', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV019'),
        ('sv020', 'd3ad9315b7be5dd53b31a273b3b3aba5defe700808305aa16a3062b76658a791', 'SV020');

      INSERT OR IGNORE INTO classes (id, code, name, lecturer_code, course_code, term_id, room_id, capacity) VALUES
        (1, 'INT101', 'Nhập môn lập trình', 'GV001', 'INT101', 1, 1, 60),
        (2, 'WEB201', 'Phát triển ứng dụng Web', 'GV001', 'WEB201', 1, 3, 45),
        (3, 'DBS202', 'Cơ sở dữ liệu', 'GV001', 'DBS202', 1, 2, 60),
        (4, 'MOB301', 'Phát triển ứng dụng di động', 'GV001', 'MOB301', 1, 3, 45),
        (5, 'SWE302', 'Công nghệ phần mềm', 'GV001', 'SWE302', 1, 1, 60),
        (6, 'NET203', 'Mạng máy tính', 'GV001', 'NET203', 1, 2, 60),
        (7, 'SEC303', 'An toàn thông tin', 'GV001', 'SEC303', 1, 3, 45),
        (8, 'AI401', 'Nhập môn trí tuệ nhân tạo', 'GV001', 'AI401', 1, 4, 80),
        (9, 'MKT201', 'Marketing căn bản', 'GV002', 'MKT201', 1, 4, 80),
        (10, 'BUS101', 'Quản trị học', 'GV002', 'BUS101', 1, 1, 60),
        (11, 'ENG101', 'Tiếng Anh học thuật', 'GV003', 'ENG101', 1, 2, 60),
        (12, 'ENG201', 'Kỹ năng giao tiếp', 'GV003', 'ENG201', 1, 2, 60);

      UPDATE classes SET course_code = code WHERE course_code IS NULL AND code IN (SELECT code FROM courses);
      UPDATE classes SET term_id = 1 WHERE term_id IS NULL;
      UPDATE classes SET room_id = 1 WHERE room_id IS NULL;

      INSERT OR IGNORE INTO enrollments VALUES
        (1, 'SV001'), (1, 'SV002'), (1, 'SV003'), (1, 'SV004'), (1, 'SV005'), (1, 'SV006'),
        (2, 'SV007'), (2, 'SV008'), (2, 'SV009'), (2, 'SV010'), (2, 'SV011'), (2, 'SV012'),
        (3, 'SV001'), (3, 'SV002'), (3, 'SV003'), (3, 'SV007'), (3, 'SV008'), (3, 'SV009'),
        (4, 'SV001'), (4, 'SV002'), (4, 'SV003'), (4, 'SV004'), (4, 'SV005'), (4, 'SV006'),
        (5, 'SV007'), (5, 'SV008'), (5, 'SV009'), (5, 'SV010'), (5, 'SV011'), (5, 'SV012'),
        (6, 'SV001'), (6, 'SV002'), (6, 'SV003'), (6, 'SV004'), (6, 'SV007'), (6, 'SV008'),
        (7, 'SV005'), (7, 'SV006'), (7, 'SV007'), (7, 'SV008'), (7, 'SV009'), (7, 'SV010'),
        (8, 'SV001'), (8, 'SV002'), (8, 'SV003'), (8, 'SV004'), (8, 'SV005'), (8, 'SV006'),
        (8, 'SV007'), (8, 'SV008'), (8, 'SV009'), (8, 'SV010'), (8, 'SV011'), (8, 'SV012'),
        (9, 'SV013'), (9, 'SV014'), (9, 'SV015'), (9, 'SV016'),
        (10, 'SV013'), (10, 'SV014'), (10, 'SV015'), (10, 'SV016'),
        (11, 'SV017'), (11, 'SV018'), (11, 'SV019'), (11, 'SV020'),
        (12, 'SV017'), (12, 'SV018'), (12, 'SV019'), (12, 'SV020');

      INSERT OR IGNORE INTO timetable_slots (id, class_id, day_of_week, scheduled_date, start_minute, end_minute, periods, room_id) VALUES
        (1, 1, 1, NULL, 450, 600, 3, 1),
        (2, 2, 2, NULL, 450, 600, 3, 3),
        (3, 3, 3, NULL, 780, 930, 3, 2),
        (4, 4, 4, NULL, 450, 600, 3, 3),
        (5, 9, 2, NULL, 780, 930, 3, 4),
        (6, 11, 5, NULL, 450, 600, 2, 2);
    `);
  }

  // --- Units ---
  listUnits(): LmsUnit[] {
    return this.db.prepare(
      "SELECT code, name, parent_code AS parentCode, level, unit_type AS unitType FROM units ORDER BY level, code",
    ).all() as unknown as LmsUnit[];
  }

  findUnit(code: string): LmsUnit | null {
    return (this.db.prepare(
      "SELECT code, name, parent_code AS parentCode, level, unit_type AS unitType FROM units WHERE code = ?",
    ).get(code) as unknown as LmsUnit | undefined) ?? null;
  }

  createUnit(unit: LmsUnit): void {
    this.db.prepare(
      "INSERT INTO units (code, name, parent_code, level, unit_type) VALUES (?, ?, ?, ?, ?)",
    ).run(unit.code, unit.name, unit.parentCode, unit.level, unit.unitType);
  }

  // --- Users & Accounts ---
  updateUnit(unit: LmsUnit) {
    this.sync.transaction(() => {
      this.db.prepare(
        "UPDATE units SET name=?,parent_code=?,level=?,unit_type=? WHERE code=?",
      )
        .run(unit.name, unit.parentCode, unit.level, unit.unitType, unit.code);
      this.db.prepare(`WITH RECURSIVE subtree(code,level) AS (
        SELECT code,level FROM units WHERE code=?
        UNION ALL SELECT u.code,s.level+1 FROM units u JOIN subtree s ON u.parent_code=s.code)
        UPDATE units SET level=(SELECT level FROM subtree WHERE subtree.code=units.code) WHERE code IN (SELECT code FROM subtree)`)
        .run(unit.code);
    });
  }
  accountState(code: string) {
    return !this.db.prepare("SELECT 1 FROM locked_users WHERE code=?").get(
      code,
    );
  }
  changeAccount(code: string, active?: boolean, passwordHash?: string) {
    this.sync.transaction(() => {
      if (active !== undefined) {
        this.db.prepare(
          active
            ? "DELETE FROM locked_users WHERE code=?"
            : "INSERT OR IGNORE INTO locked_users VALUES(?)",
        ).run(code);
      }
      if (
        passwordHash &&
        !this.db.prepare(
          "UPDATE accounts SET password_hash=? WHERE user_code=?",
        ).run(passwordHash, code).changes
      ) throw new Error("Account missing");
    });
  }
  private readonly userColumns =
    "code, fullname, role, unit_code AS unitCode, email, phone, date_of_birth AS dateOfBirth, gender, address, program_name AS programName, cohort, study_mode AS studyMode";

  listUsers(): LmsUser[] {
    return this.db.prepare(
      `SELECT ${this.userColumns} FROM users ORDER BY code`,
    ).all() as unknown as LmsUser[];
  }

  findAccount(username: string): LmsAccount | null {
    return (this.db.prepare(
      "SELECT username, password_hash AS passwordHash, user_code AS userCode FROM accounts WHERE username = ?",
    ).get(username) as unknown as LmsAccount | undefined) ?? null;
  }

  findUser(code: string): LmsUser | null {
    return (this.db.prepare(
      `SELECT ${this.userColumns} FROM users WHERE code = ?`,
    ).get(code) as unknown as LmsUser | undefined) ?? null;
  }

  createUserWithAccount(
    user: LmsUser,
    account: LmsAccount,
    grants?: unknown[],
  ): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare(
        `INSERT INTO users (
          code, fullname, role, unit_code, email, phone, date_of_birth,
          gender, address, program_name, cohort, study_mode, attendance_grants
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        user.code,
        user.fullname,
        user.role,
        user.unitCode,
        user.email ?? null,
        user.phone ?? null,
        user.dateOfBirth ?? null,
        user.gender ?? null,
        user.address ?? null,
        user.programName ?? null,
        user.cohort ?? null,
        user.studyMode ?? null,
        grants ? JSON.stringify(grants) : null,
      );
      this.db.prepare(
        "INSERT INTO accounts (username, password_hash, user_code) VALUES (?, ?, ?)",
      ).run(account.username, account.passwordHash, account.userCode);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  updateUser(code: string, input: UpdateLmsUserInput): LmsUser | null {
    const existing = this.findUser(code);
    if (!existing) return null;
    const next: LmsUser = {
      ...existing,
      fullname: input.fullname ?? existing.fullname,
      unitCode: input.unitCode ?? existing.unitCode,
      email: input.email !== undefined ? input.email : existing.email ?? null,
      phone: input.phone !== undefined ? input.phone : existing.phone ?? null,
      dateOfBirth: input.dateOfBirth !== undefined
        ? input.dateOfBirth
        : existing.dateOfBirth ?? null,
      gender: input.gender !== undefined
        ? input.gender
        : existing.gender ?? null,
      address: input.address !== undefined
        ? input.address
        : existing.address ?? null,
      programName: input.programName !== undefined
        ? input.programName
        : existing.programName ?? null,
      cohort: input.cohort !== undefined
        ? input.cohort
        : existing.cohort ?? null,
      studyMode: input.studyMode !== undefined
        ? input.studyMode
        : existing.studyMode ?? null,
    };
    this.db.prepare(
      `UPDATE users SET
        fullname = ?, unit_code = ?, email = ?, phone = ?, date_of_birth = ?,
        gender = ?, address = ?, program_name = ?, cohort = ?, study_mode = ?
       WHERE code = ?`,
    ).run(
      next.fullname,
      next.unitCode,
      next.email ?? null,
      next.phone ?? null,
      next.dateOfBirth ?? null,
      next.gender ?? null,
      next.address ?? null,
      next.programName ?? null,
      next.cohort ?? null,
      next.studyMode ?? null,
      code,
    );
    return next;
  }

  // --- Campuses, Buildings (duy nhất lưu GPS), Rooms (không lưu GPS) ---
  listCampuses(): LmsCampus[] {
    return this.db.prepare(
      "SELECT id, code, name FROM campuses ORDER BY code",
    ).all() as unknown as LmsCampus[];
  }

  findCampus(id: number): LmsCampus | null {
    return (this.db.prepare(
      "SELECT id, code, name FROM campuses WHERE id = ?",
    ).get(id) as unknown as LmsCampus | undefined) ?? null;
  }

  findCampusByCode(code: string): LmsCampus | null {
    return (this.db.prepare(
      "SELECT id, code, name FROM campuses WHERE code = ?",
    ).get(code) as unknown as LmsCampus | undefined) ?? null;
  }

  saveCampus(input: Omit<LmsCampus, "id">, id?: number): LmsCampus {
    if (id === undefined) {
      const result = this.db.prepare(
        "INSERT INTO campuses (code, name) VALUES (?, ?)",
      ).run(input.code, input.name);
      return { id: Number(result.lastInsertRowid), ...input };
    }
    this.db.prepare(
      "UPDATE campuses SET code = ?, name = ? WHERE id = ?",
    ).run(input.code, input.name, id);
    return { id, ...input };
  }

  saveBuilding(input: Omit<LmsBuilding, "id">, id?: number): LmsBuilding {
    const {
      campusId = null,
      code,
      name,
      campus,
      latitude,
      longitude,
      radius,
      active,
    } = input;
    const values = [
      campusId,
      code,
      name,
      campus,
      latitude,
      longitude,
      radius,
      active,
    ];
    if (id === undefined) {
      const result = this.db.prepare(
        "INSERT INTO buildings (campus_id, code, name, campus, latitude, longitude, radius, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(...values);
      id = Number(result.lastInsertRowid);
    } else {
      this.db.prepare(
        "UPDATE buildings SET campus_id=?, code=?, name=?, campus=?, latitude=?, longitude=?, radius=?, active=? WHERE id=?",
      ).run(...values, id);
    }
    return { ...input, campusId, id };
  }

  listBuildings(includeInactive = false): LmsBuilding[] {
    return this.db.prepare(
      "SELECT id, campus_id AS campusId, campus, code, name, latitude, longitude, radius, active FROM buildings WHERE active = 1 OR ? ORDER BY code",
    ).all(Number(includeInactive)) as unknown as LmsBuilding[];
  }

  findBuilding(id: number): LmsBuilding | null {
    return (this.db.prepare(
      "SELECT id, campus_id AS campusId, campus, code, name, latitude, longitude, radius, active FROM buildings WHERE id = ? AND active = 1",
    ).get(id) as unknown as LmsBuilding | undefined) ?? null;
  }

  listRooms(includeInactive = false): LmsRoom[] {
    return this.db.prepare(
      "SELECT id, code, name, building_id AS buildingId, floor, capacity, active FROM rooms WHERE active = 1 OR ? ORDER BY code",
    ).all(Number(includeInactive)) as unknown as LmsRoom[];
  }

  findRoom(id: number): LmsRoom | null {
    return (this.db.prepare(
      "SELECT id, code, name, building_id AS buildingId, floor, capacity, active FROM rooms WHERE id = ?",
    ).get(id) as unknown as LmsRoom | undefined) ?? null;
  }

  findRoomByCode(code: string): LmsRoom | null {
    return (this.db.prepare(
      "SELECT id, code, name, building_id AS buildingId, floor, capacity, active FROM rooms WHERE code = ?",
    ).get(code) as unknown as LmsRoom | undefined) ?? null;
  }

  saveRoom(input: Omit<LmsRoom, "id">, id?: number): LmsRoom {
    const values = [
      input.code,
      input.name,
      input.buildingId,
      input.floor,
      input.capacity,
      input.active,
    ];
    if (id === undefined) {
      const result = this.db.prepare(
        "INSERT INTO rooms (code, name, building_id, floor, capacity, active) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(...values);
      return { id: Number(result.lastInsertRowid), ...input };
    }
    this.db.prepare(
      "UPDATE rooms SET code=?, name=?, building_id=?, floor=?, capacity=?, active=? WHERE id=?",
    ).run(...values, id);
    return { id, ...input };
  }

  // --- Academic Terms & Courses ---
  listTerms(): LmsAcademicTerm[] {
    return this.db.prepare(
      "SELECT id, code, name, academic_year AS academicYear, semester, start_date AS startDate, end_date AS endDate FROM academic_terms ORDER BY start_date DESC, id DESC",
    ).all() as unknown as LmsAcademicTerm[];
  }

  findTerm(id: number): LmsAcademicTerm | null {
    return (this.db.prepare(
      "SELECT id, code, name, academic_year AS academicYear, semester, start_date AS startDate, end_date AS endDate FROM academic_terms WHERE id = ?",
    ).get(id) as unknown as LmsAcademicTerm | undefined) ?? null;
  }

  findTermByCode(code: string): LmsAcademicTerm | null {
    return (this.db.prepare(
      "SELECT id, code, name, academic_year AS academicYear, semester, start_date AS startDate, end_date AS endDate FROM academic_terms WHERE code = ?",
    ).get(code) as unknown as LmsAcademicTerm | undefined) ?? null;
  }

  saveTerm(input: Omit<LmsAcademicTerm, "id">, id?: number): LmsAcademicTerm {
    const values = [
      input.code,
      input.name,
      input.academicYear,
      input.semester,
      input.startDate,
      input.endDate,
    ];
    if (id === undefined) {
      const result = this.db.prepare(
        "INSERT INTO academic_terms (code, name, academic_year, semester, start_date, end_date) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(...values);
      return { id: Number(result.lastInsertRowid), ...input };
    }
    this.db.prepare(
      "UPDATE academic_terms SET code=?, name=?, academic_year=?, semester=?, start_date=?, end_date=? WHERE id=?",
    ).run(...values, id);
    return { id, ...input };
  }

  listCourses(includeInactive = false): LmsCourse[] {
    return this.db.prepare(
      "SELECT id, code, name, credits, total_periods AS totalPeriods, unit_code AS unitCode, active FROM courses WHERE active = 1 OR ? ORDER BY code",
    ).all(Number(includeInactive)) as unknown as LmsCourse[];
  }

  findCourseByCode(code: string): LmsCourse | null {
    return (this.db.prepare(
      "SELECT id, code, name, credits, total_periods AS totalPeriods, unit_code AS unitCode, active FROM courses WHERE code = ?",
    ).get(code) as unknown as LmsCourse | undefined) ?? null;
  }

  saveCourse(input: Omit<LmsCourse, "id">, id?: number): LmsCourse {
    const values = [
      input.code,
      input.name,
      input.credits,
      input.totalPeriods,
      input.unitCode,
      input.active,
    ];
    if (id === undefined) {
      const result = this.db.prepare(
        "INSERT INTO courses (code, name, credits, total_periods, unit_code, active) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(...values);
      return { id: Number(result.lastInsertRowid), ...input };
    }
    this.db.prepare(
      "UPDATE courses SET code=?, name=?, credits=?, total_periods=?, unit_code=?, active=? WHERE id=?",
    ).run(...values, id);
    return { id, ...input };
  }

  // --- Classes (Lớp học phần) & Enrollments (Danh sách đăng ký học phần) ---
  private readonly classColumns =
    "id, code, name, lecturer_code AS lecturerCode, course_code AS courseCode, term_id AS termId, room_id AS roomId, capacity";

  listClasses(): LmsClass[] {
    return this.db.prepare(
      `SELECT ${this.classColumns} FROM classes ORDER BY code`,
    ).all() as unknown as LmsClass[];
  }

  findClass(id: number): LmsClass | null {
    return (this.db.prepare(
      `SELECT ${this.classColumns} FROM classes WHERE id = ?`,
    ).get(id) as unknown as LmsClass | undefined) ?? null;
  }

  findClassByCode(code: string): LmsClass | null {
    return (this.db.prepare(
      `SELECT ${this.classColumns} FROM classes WHERE code = ?`,
    ).get(code) as unknown as LmsClass | undefined) ?? null;
  }

  createClassWithEnrollments(input: CreateLmsClassInput): LmsClass {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = this.db.prepare(
        "INSERT INTO classes (code, name, lecturer_code, course_code, term_id, room_id, capacity) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(
        input.code,
        input.name,
        input.lecturerCode,
        input.courseCode ?? null,
        input.termId ?? null,
        input.roomId ?? null,
        input.capacity ?? 60,
      );
      const id = Number(result.lastInsertRowid);
      const insertEnrollment = this.db.prepare(
        "INSERT INTO enrollments (class_id, student_code) VALUES (?, ?)",
      );
      for (const studentCode of input.studentCodes) {
        insertEnrollment.run(id, studentCode);
      }
      this.queueClass(id);
      this.db.exec("COMMIT");
      return {
        id,
        code: input.code,
        name: input.name,
        lecturerCode: input.lecturerCode,
        courseCode: input.courseCode ?? null,
        termId: input.termId ?? null,
        roomId: input.roomId ?? null,
        capacity: input.capacity ?? 60,
      };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  updateClass(id: number, input: UpdateLmsClassInput): LmsClass | null {
    const existing = this.findClass(id);
    if (!existing) return null;
    const next: LmsClass = {
      ...existing,
      name: input.name ?? existing.name,
      lecturerCode: input.lecturerCode ?? existing.lecturerCode,
      courseCode: input.courseCode !== undefined
        ? input.courseCode
        : existing.courseCode ?? null,
      termId: input.termId !== undefined
        ? input.termId
        : existing.termId ?? null,
      roomId: input.roomId !== undefined
        ? input.roomId
        : existing.roomId ?? null,
      capacity: input.capacity !== undefined
        ? input.capacity
        : existing.capacity ?? 60,
    };
    return this.sync.transaction(() => {
      this.db.prepare(
        "UPDATE classes SET name=?, lecturer_code=?, course_code=?, term_id=?, room_id=?, capacity=? WHERE id=?",
      ).run(
        next.name,
        next.lecturerCode,
        next.courseCode ?? null,
        next.termId ?? null,
        next.roomId ?? null,
        next.capacity ?? 60,
        id,
      );
      this.queueClass(id);
      return next;
    });
  }

  listStudentCodes(classId: number): string[] {
    return (this.db.prepare(
      "SELECT student_code FROM enrollments WHERE class_id = ? ORDER BY student_code",
    ).all(classId) as { student_code: string }[]).map((row) =>
      row.student_code
    );
  }

  listStudents(classId: number): LmsUser[] {
    return this.db.prepare(`
      SELECT users.code, users.fullname, users.role, users.unit_code AS unitCode,
             users.email, users.phone, users.date_of_birth AS dateOfBirth,
             users.gender, users.address, users.program_name AS programName,
             users.cohort, users.study_mode AS studyMode
      FROM enrollments
      JOIN users ON users.code = enrollments.student_code
      WHERE enrollments.class_id = ?
      ORDER BY users.code
    `).all(classId) as unknown as LmsUser[];
  }

  private queueClass(classId: number) {
    this.sync.enqueue("class", String(classId), {
      course: this.findClass(classId),
      codes: this.listStudentCodes(classId),
    });
  }
  replaceEnrollments(classId: number, studentCodes: string[]) {
    this.sync.transaction(() => {
      const current = new Set(this.listStudentCodes(classId));
      const next = new Set(studentCodes);
      const remove = this.db.prepare(
        "DELETE FROM enrollments WHERE class_id=? AND student_code=?",
      );
      const add = this.db.prepare(
        "INSERT INTO enrollments(class_id,student_code) VALUES(?,?)",
      );
      for (const code of current) {
        if (!next.has(code)) remove.run(classId, code);
      }
      for (const code of next) if (!current.has(code)) add.run(classId, code);
      this.queueClass(classId);
    });
  }
  addEnrollments(classId: number, codes: string[]) {
    this.replaceEnrollments(classId, [
      ...this.listStudentCodes(classId),
      ...codes,
    ]);
  }
  removeEnrollment(classId: number, code: string) {
    this.replaceEnrollments(
      classId,
      this.listStudentCodes(classId).filter((c) => c !== code),
    );
  }
  transferStudent(from: number, to: number, code: string) {
    this.sync.transaction(() => {
      this.removeEnrollment(from, code);
      this.addEnrollments(to, [code]);
    });
  }

  listTimetableSlots(classId?: number): LmsTimetableSlot[] {
    if (classId !== undefined) {
      return this.db.prepare(
        `SELECT id, class_id AS classId, day_of_week AS dayOfWeek,
                scheduled_date AS scheduledDate, start_minute AS startMinute,
                end_minute AS endMinute, periods, room_id AS roomId
         FROM timetable_slots
         WHERE class_id = ?
         ORDER BY COALESCE(scheduled_date, ''), day_of_week, start_minute`,
      ).all(classId) as unknown as LmsTimetableSlot[];
    }
    return this.db.prepare(
      `SELECT id, class_id AS classId, day_of_week AS dayOfWeek,
              scheduled_date AS scheduledDate, start_minute AS startMinute,
              end_minute AS endMinute, periods, room_id AS roomId
       FROM timetable_slots
       ORDER BY day_of_week, COALESCE(scheduled_date, ''), start_minute`,
    ).all() as unknown as LmsTimetableSlot[];
  }

  findTimetableSlot(id: number): LmsTimetableSlot | null {
    return (this.db.prepare(
      `SELECT id, class_id AS classId, day_of_week AS dayOfWeek,
              scheduled_date AS scheduledDate, start_minute AS startMinute,
              end_minute AS endMinute, periods, room_id AS roomId
       FROM timetable_slots WHERE id = ?`,
    ).get(id) as unknown as LmsTimetableSlot | undefined) ?? null;
  }

  createTimetableSlot(input: SaveLmsTimetableSlotInput): LmsTimetableSlot {
    const result = this.db.prepare(
      `INSERT INTO timetable_slots (class_id, day_of_week, scheduled_date, start_minute, end_minute, periods, room_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.classId,
      input.dayOfWeek,
      input.scheduledDate,
      input.startMinute,
      input.endMinute,
      input.periods,
      input.roomId,
    );
    return { id: Number(result.lastInsertRowid), ...input };
  }

  updateTimetableSlot(
    id: number,
    input: Partial<Omit<SaveLmsTimetableSlotInput, "classId">>,
  ): LmsTimetableSlot | null {
    const existing = this.findTimetableSlot(id);
    if (!existing) return null;
    const next: LmsTimetableSlot = {
      ...existing,
      dayOfWeek: input.dayOfWeek ?? existing.dayOfWeek,
      scheduledDate: input.scheduledDate !== undefined
        ? input.scheduledDate
        : existing.scheduledDate,
      startMinute: input.startMinute ?? existing.startMinute,
      endMinute: input.endMinute ?? existing.endMinute,
      periods: input.periods ?? existing.periods,
      roomId: input.roomId !== undefined ? input.roomId : existing.roomId,
    };
    this.db.prepare(
      `UPDATE timetable_slots
       SET day_of_week=?, scheduled_date=?, start_minute=?, end_minute=?, periods=?, room_id=?
       WHERE id=?`,
    ).run(
      next.dayOfWeek,
      next.scheduledDate,
      next.startMinute,
      next.endMinute,
      next.periods,
      next.roomId,
      id,
    );
    return next;
  }

  deleteTimetableSlot(id: number): boolean {
    const result = this.db.prepare("DELETE FROM timetable_slots WHERE id = ?")
      .run(id);
    return Number(result.changes) > 0;
  }

  // --- Grades ---
  listClassGrades(classId: number): LmsClassGrade[] {
    return this.db.prepare(
      `SELECT class_id AS classId, student_code AS studentCode,
              verified=0 AS needsVerification, attendance_score AS attendanceScore, midterm_score AS midtermScore,
              final_exam_score AS finalExamScore, final_score AS finalScore,
              letter_grade AS letterGrade, note, updated_at AS updatedAt
       FROM class_grades
       WHERE class_id = ?
       ORDER BY student_code`,
    ).all(classId) as unknown as LmsClassGrade[];
  }

  upsertClassGrade(grade: LmsClassGrade): LmsClassGrade {
    this.db.prepare(
      `INSERT INTO class_grades (
        class_id, student_code, attendance_score, midterm_score,
        final_exam_score, final_score, letter_grade, note, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(class_id, student_code) DO UPDATE SET
        verified = 1, attendance_score = excluded.attendance_score,
        midterm_score = excluded.midterm_score,
        final_exam_score = excluded.final_exam_score,
        final_score = excluded.final_score,
        letter_grade = excluded.letter_grade,
        note = excluded.note,
        updated_at = excluded.updated_at`,
    ).run(
      grade.classId,
      grade.studentCode,
      grade.attendanceScore,
      grade.midtermScore,
      grade.finalExamScore,
      grade.finalScore,
      grade.letterGrade,
      grade.note,
      grade.updatedAt,
    );
    this.db.prepare(
      "DELETE FROM verification_queue WHERE kind='grade' AND ref=?",
    ).run(grade.classId + ":" + grade.studentCode);
    return grade;
  }

  // --- Notifications ---
  private readonly notificationColumns =
    "id, student_code AS studentCode, class_id AS classId, type, title, message, absent_periods AS absentPeriods, total_periods AS totalPeriods, absent_rate AS absentRate, email_to AS emailTo, email_status AS emailStatus, read_at AS readAt, created_at AS createdAt";

  listNotificationsByClass(classId: number): LmsNotification[] {
    return this.db.prepare(
      `SELECT ${this.notificationColumns} FROM lms_notifications WHERE verified=1 AND class_id = ? ORDER BY id DESC`,
    ).all(classId) as unknown as LmsNotification[];
  }

  listNotificationsByStudent(studentCode: string): LmsNotification[] {
    return this.db.prepare(
      `SELECT ${this.notificationColumns} FROM lms_notifications WHERE verified=1 AND student_code = ? ORDER BY id DESC`,
    ).all(studentCode) as unknown as LmsNotification[];
  }

  findNotificationByStudentClassType(
    studentCode: string,
    classId: number,
    type: LmsNotificationType,
  ): LmsNotification | null {
    return (this.db.prepare(
      `SELECT ${this.notificationColumns} FROM lms_notifications WHERE verified=1 AND student_code = ? AND class_id = ? AND type = ? ORDER BY id DESC LIMIT 1`,
    ).get(studentCode, classId, type) as unknown as
      | LmsNotification
      | undefined) ??
      null;
  }

  createNotification(input: CreateLmsNotificationInput): LmsNotification {
    const createdAt = new Date().toISOString();
    const result = this.db.prepare(
      `INSERT INTO lms_notifications (
        student_code, class_id, type, title, message, absent_periods,
        total_periods, absent_rate, email_to, email_status, read_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    ).run(
      input.studentCode,
      input.classId,
      input.type,
      input.title,
      input.message,
      input.absentPeriods,
      input.totalPeriods,
      input.absentRate,
      input.emailTo,
      input.emailStatus,
      createdAt,
    );
    return {
      id: Number(result.lastInsertRowid),
      ...input,
      readAt: null,
      createdAt,
    };
  }

  markNotificationRead(
    id: number,
    studentCode: string,
  ): LmsNotification | null {
    const now = new Date().toISOString();
    const result = this.db.prepare(
      "UPDATE lms_notifications SET read_at = COALESCE(read_at, ?) WHERE verified=1 AND id = ? AND student_code = ?",
    ).run(now, id, studentCode);
    if (Number(result.changes) === 0) return null;
    return (this.db.prepare(
      `SELECT ${this.notificationColumns} FROM lms_notifications WHERE id = ?`,
    ).get(id) as unknown as LmsNotification | undefined) ?? null;
  }

  // --- Sessions ---
  createSession(input: CreateLmsSessionInput): LmsSession {
    return this.sync.transaction(() => {
      const externalId = `LMS-${crypto.randomUUID()}`;
      const createdAt = new Date().toISOString();
      const periods = input.periods ?? 3;
      const course = input.classId ? this.findClass(input.classId) : null;
      const organizerCode = course?.lecturerCode ?? input.organizerCode;
      const participantCodes = course
        ? this.listStudentCodes(course.id)
        : input.participantCodes;
      if (!organizerCode || !participantCodes?.length) {
        throw new Error("Missing session roster");
      }
      const result = this.db.prepare(
        "INSERT INTO lms_sessions (external_id, class_id, title, latitude, longitude, radius, open_at, close_at, periods, created_at, organizer_code, participants, building_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(
        externalId,
        input.classId,
        input.title,
        input.latitude,
        input.longitude,
        input.radius,
        input.openAt,
        input.closeAt,
        periods,
        createdAt,
        organizerCode,
        JSON.stringify(participantCodes),
        input.buildingId,
      );
      const session = {
        id: Number(result.lastInsertRowid),
        externalId,
        createdAt,
        ...input,
        periods,
      };
      this.sync.enqueue("session", externalId, {
        session,
        organizerCode,
        participantCodes,
        course,
      });
      return session;
    });
  }
  sessionOwner(externalId: string) {
    return this.db.prepare(
      "SELECT class_id AS classId, organizer_code AS organizerCode FROM lms_sessions WHERE external_id=?",
    ).get(externalId) as {
      classId: number | null;
      organizerCode: string | null;
    } | undefined;
  }

  listSessionsByClass(classId: number): LmsSession[] {
    const rows = this.db.prepare(
      `SELECT id, external_id AS externalId, class_id AS classId, title,
              latitude, longitude, radius, open_at AS openAt,
              close_at AS closeAt, periods, building_id AS buildingId, created_at AS createdAt, organizer_code AS organizerCode, participants, (SELECT state FROM sync_jobs WHERE kind='session' AND key=external_id) AS syncState
       FROM lms_sessions
       WHERE class_id = ?
       ORDER BY id DESC`,
    ).all(
      classId,
    ) as unknown as (LmsSession & { participants: string | null })[];
    return rows.map(({ participants, ...session }) => ({
      ...session,
      participantCodes: participants ? JSON.parse(participants) : undefined,
    }));
  }

  close(): void {
    this.db.close();
  }

  private allowGeneralSessions(): void {
    const classId =
      (this.db.prepare("PRAGMA table_info(lms_sessions)").all() as {
        name: string;
        notnull: number;
      }[]).find((column) => column.name === "class_id");
    if (classId?.notnull !== 1) return;

    this.db.exec(`
      BEGIN IMMEDIATE;
      ALTER TABLE lms_sessions RENAME TO lms_sessions_legacy;
      CREATE TABLE lms_sessions (id INTEGER PRIMARY KEY, external_id TEXT UNIQUE NOT NULL, class_id INTEGER, title TEXT NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL, radius REAL NOT NULL, open_at TEXT NOT NULL, close_at TEXT NOT NULL, periods INTEGER NOT NULL DEFAULT 3, created_at TEXT NOT NULL);
      INSERT INTO lms_sessions SELECT id, external_id, class_id, title, latitude, longitude, radius, open_at, close_at, periods, created_at FROM lms_sessions_legacy;
      DROP TABLE lms_sessions_legacy;
      COMMIT;
    `);
  }
}
