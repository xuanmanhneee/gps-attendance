-- Bổ sung cột niên khóa (ví dụ: 2023-2027) cho bảng users khi nhập danh sách sinh viên từ Excel.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "academic_year" VARCHAR(20);
