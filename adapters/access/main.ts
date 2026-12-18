import { createApp } from './app';
import { connect } from './db';
const db = connect(process.env.ACCESS_DATABASE_URL!);
createApp(db, process.env.ATTENDANCE_URL ?? 'http://127.0.0.1:38000').listen(
  Number(process.env.ACCESS_PORT ?? 38083),
  '127.0.0.1',
);
