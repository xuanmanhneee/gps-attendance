import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('/data/lms.sqlite');
db.exec('BEGIN');
const user = db.prepare(
  "INSERT INTO users(code,fullname,role,unit_code) SELECT ?,?,role,unit_code FROM users WHERE code='SV001'",
);
const account = db.prepare(
  "INSERT INTO accounts SELECT ?,password_hash,? FROM accounts WHERE user_code='SV001'",
);
for (let i = 1; i <= 10000; i++) {
  const code = 'LOAD' + String(i).padStart(6, '0');
  if (
    !user.run(code, code).changes ||
    !account.run(code.toLowerCase(), code).changes
  )
    throw Error(code);
}
db.exec('COMMIT');
db.close();
