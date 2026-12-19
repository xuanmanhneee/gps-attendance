import assert from 'node:assert/strict';
import { createIntegrationClient } from '@gps-attendance/sdk/server';
import { classroom } from './lms.ts';
import { hrm } from './hrm.mjs';

const { url, key, input, mappers } = JSON.parse(
  typeof Deno === 'undefined'
    ? process.env.SDK_FIXTURE
    : Deno.env.get('SDK_FIXTURE'),
);
assert.equal(new URL(url).hostname, '127.0.0.1');
// Chỉ fixture E2E thay proxy HTTPS bằng HTTP loopback của Nest.
const config = {
  baseUrl: 'https://attendance.invalid',
  apiKey: key,
  fetch: (target, init) => {
    const { pathname, search } = new URL(target);
    return fetch(url + pathname + search, {
      ...init,
      headers: { ...init.headers, 'x-forwarded-proto': 'https' },
    });
  },
};
const api = createIntegrationClient(config);
const teacher = classroom(config, { code: 'O', teacher: true, assigned: [] });
const assistant = classroom(config, {
  code: 'P',
  teacher: false,
  assigned: ['S'],
});
if (mappers && typeof Deno !== 'undefined') {
  const { createDatabase } = await import('./src/database/database.ts');
  const { mapLmsUnitToAttendance } =
    await import('./src/integration/lms-unit.mapper.ts');
  const { mapLmsSessionToAttendance } =
    await import('./src/integration/lms-session.mapper.ts');
  const { mapLmsCourseToAttendanceTag } =
    await import('./src/integration/lms-course.mapper.ts');
  const database = createDatabase(':memory:');
  try {
    const repo = database.repository;
    const course = repo.listClasses()[0];
    const roster = repo.listStudentCodes(course.id);
    assert.ok(roster.length);
    await api.syncUnits(repo.listUnits().map(mapLmsUnitToAttendance));
    await api.syncUsers(
      repo
        .listUsers()
        .filter((user) => user.role !== 'admin')
        .map(({ code, fullname, unitCode }) => ({ code, fullname, unitCode })),
    );
    await api.syncTags([mapLmsCourseToAttendanceTag(course, roster)]);
    const { organizerCode, ...session } = mapLmsSessionToAttendance(
      { ...input, externalId: 'LMS-' + course.id },
      course.lecturerCode,
      roster,
    );
    const student = roster[0];
    const grants = ['session.mine', 'user.read', 'attendance.checkin'].map(
      (permission) => ({ permission, scope: 'own' }),
    );
    const saved = await api.updatePermissions(student, grants);
    assert.ok(saved.userId > 0);
    assert.deepEqual(await api.getPermissions(student), {
      code: student,
      userId: saved.userId,
      grants,
    });
    await api.updatePermissions(
      organizerCode,
      ['session.create', 'session.read', 'record.read', 'session.cancel'].map(
        (permission) => ({ permission, scope: 'own' }),
      ),
    );
    const lecturer = classroom(config, {
      code: organizerCode,
      teacher: true,
      assigned: [],
    });
    assert.equal(
      (await lecturer.create(session)).participantCount,
      roster.length,
    );
    assert.equal(
      (await lecturer.read(session.externalId)).externalId,
      session.externalId,
    );
    await assert.rejects(teacher.read(session.externalId), { status: 404 });
    await lecturer.cancel(session.externalId);
  } finally {
    database.close();
  }
}
assert.equal((await teacher.read('S')).title, input.title);
const finalResult = await teacher.records('S');
assert.equal(finalResult.finalized, true);
assert.equal(finalResult.records[0].status, 'present');
assert.equal((await assistant.read('S')).title, input.title);
await assert.rejects(assistant.cancel('S'), { status: 403 });
const result = await hrm(config, { code: 'P', unitCode: 'D' }).report(['S']);
assert.equal(result.sessions[0].externalId, 'S');
