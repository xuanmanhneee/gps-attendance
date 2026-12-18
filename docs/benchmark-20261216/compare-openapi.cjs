// So sánh Swagger của hai bản đã build bằng Nest CLI (có plugin Swagger).
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const parse = (file) =>
  JSON.parse(readFileSync(file, 'utf8'), (key, value) =>
    ['enum', 'required'].includes(key) && Array.isArray(value)
      ? value.sort()
      : value,
  );
const old = parse(process.argv[2]),
  next = parse(process.argv[3]);
const schemas = old.components.schemas;
assert.equal(Object.keys(schemas).length, 31);
const account = schemas.CreateAccountWithUserDto;
delete account.properties.role;
account.required = account.required.filter((name) => name !== 'role').sort();
for (const [name, schema] of Object.entries(schemas))
  assert.deepEqual(next.components.schemas[name], schema, 'Schema ' + name);
let count = 0;
for (const [path, methods] of Object.entries(old.paths)) {
  const target = path
    .replace(/^\/v0\//, '/v2/')
    .replace(/^\/(tags|units)\b/, '/v2/$1');
  for (const [method, op] of Object.entries(methods)) {
    const current = next.paths[target]?.[method];
    assert.ok(current, method + ' ' + target);
    // Hai mô tả đăng nhập thay đổi khi chuyển JWT sang v2.
    if (/^\/v2\/admin\/auth\/(login|refresh)$/.test(target))
      op.summary = current.summary;
    assert.deepEqual(current, op, method + ' ' + target);
    count++;
  }
}
assert.equal(count, 72);
const lms = parse(process.argv[4]);
const extra = Object.entries(lms.components.schemas).filter(
  ([name]) => !Object.hasOwn(schemas, name),
);
assert.equal(extra.length, 8);
for (const [name, dto] of extra) {
  const fields = dto.properties;
  const drop =
    name === 'IntegrationUserDto'
      ? 'role'
      : ['IntegrationAnalyticsDto', 'CreateIntegrationSessionDto'].includes(
            name,
          )
        ? 'organizerCode'
        : null;
  if (drop) {
    assert.ok(fields[drop]);
    delete fields[drop];
    dto.required = dto.required.filter((field) => field !== drop);
  }
  if (
    [
      'IntegrationUnitDto',
      'IntegrationUserDto',
      'IntegrationTagDto',
      'CreateIntegrationSessionDto',
    ].includes(name)
  ) {
    for (const [key, field] of Object.entries(fields)) {
      if (
        field.type === 'string' &&
        !['openAt', 'closeAt', 'parentCode'].includes(key)
      )
        field.pattern = '^\\S(?:.*\\S)?$';
    }
    if (fields.participantCodes)
      Object.assign(fields.participantCodes.items, {
        maxLength: 50,
        pattern: '^\\S(?:.*\\S)?$',
      });
    if (fields.radius)
      Object.assign(fields.radius, { minimum: 0.01, maximum: 999999.99 });
  }
  assert.deepEqual(next.components.schemas[name], dto, name);
}
for (const [path, methods] of Object.entries(lms.paths)) {
  if (!path.startsWith('/v1/integration/')) continue;
  for (const [method, op] of Object.entries(methods)) {
    const current = next.paths[path.replace('/v1/', '/v2/')][method];
    if (path.startsWith('/v1/integration/mobile/')) {
      op.tags = ['Integration', ...op.tags];
      op.summary = '';
    }
    if (method === 'get' && path.startsWith('/v1/integration/sessions/'))
      op.responses['200'].content = {
        'application/json': { schema: { type: 'object' } },
      };
    if (path.endsWith('/attendance-sessions/me')) {
      assert.deepEqual(
        current.parameters.map((p) => [p.name, p.in, p.required]),
        ['scope', 'before', 'limit', 'from', 'until'].map((k) => [
          k,
          'query',
          false,
        ]),
      );
      op.parameters = current.parameters;
    }
    assert.deepEqual(current, op, path);
    count++;
  }
}
assert.equal(count, 84);
console.log(count, 'operations and 39 schemas match after v2 changes');
