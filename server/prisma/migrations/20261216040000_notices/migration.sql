CREATE TABLE attendance_notices (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
 version TEXT NOT NULL, kind TEXT NOT NULL, seen BOOLEAN NOT NULL DEFAULT FALSE,
 PRIMARY KEY(user_id,session_id)
);
