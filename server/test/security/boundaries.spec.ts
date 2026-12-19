import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { IntegrationController } from '../../src/integration/integration.controller';
import { POLICY, has } from '../../src/permissions/policy';
import { delegation } from '../../src/integration/access';
import { actor } from './actor';

const root = resolve(__dirname, '../../..');
const contract = readFileSync(
  resolve(root, 'docs/integration/permissions-v2.openapi.yaml'),
  'utf8',
);
it('Core không nhập RBAC, hợp đồng không nhận role', () => {
  for (const folder of ['server/src', 'packages/shared/src']) {
    const base = resolve(root, folder);
    for (const file of readdirSync(base, {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (
        !file.endsWith('.ts') ||
        (folder === 'server/src' &&
          /^(roles\/|account\/|auth\/|prisma\/seed\/|prisma\/prisma\.seed\.ts$|app\.module\.ts$)/.test(
            file.replaceAll('\\', '/'),
          )) ||
        file.replaceAll('\\', '/').startsWith('prisma/generated/')
      )
        continue;
      const source = readFileSync(resolve(base, file), 'utf8');
      if (
        /['"][^'"\n]*(?:\/adapters\/|@gps-attendance\/access-adapter|\/standalone\/)|\b(?:StandaloneModule|standaloneRole|standaloneMembership|roleId|groupId|RolesGuard|UserRole|AccountRole)\b|access_adapter\.|\/roles\/|\/account\/|\.account(?:Role)?\.|JOIN accounts\b|@Roles\s*\(|\brole\??\s*:/i.test(
          source,
        )
      )
        throw Error(file);
    }
  }
  const schema = readFileSync(
    resolve(root, 'server/prisma/schema.prisma'),
    'utf8',
  );
  expect(schema.split('model User {')[1].split('}')[0]).not.toMatch(
    /role|membership/i,
  );
  expect(schema).not.toContain('UserAccess');
  expect(contract).not.toMatch(/\broles?\s*:/i);
});
it('khớp method, URL và permission của cả 14 thao tác OpenAPI', () => {
  const expected = contract.split(/(?=^  \/)/m).flatMap((block) => {
    const path = block.match(/^  (\/v2\/integration\/[^:\n]+):/)?.[1];
    return path
      ? [
          ...block.matchAll(
            /^    (get|post|put):[^]*?x-permission: ([\w.]+)/gm,
          ),
        ].map(([, method, action]) => [method, path, action])
      : [];
  });
  expect(expected).toHaveLength(14);
  const prototype = IntegrationController.prototype;
  const actual = Object.getOwnPropertyNames(prototype).flatMap((name) => {
    const fn = prototype[name as keyof typeof prototype];
    const policy = Reflect.getMetadata(POLICY, fn);
    if (!policy?.integration) return [];
    const path =
      '/' +
      Reflect.getMetadata(PATH_METADATA, IntegrationController) +
      '/' +
      Reflect.getMetadata(PATH_METADATA, fn);
    return [
      [
        RequestMethod[Reflect.getMetadata(METHOD_METADATA, fn)].toLowerCase(),
        path.replace(':externalId', '{externalId}').replace(':code', '{code}'),
        policy.action,
      ],
    ];
  });
  expect(actual.sort()).toEqual(expected.sort());
});
it('cùng grant cho cùng kết quả khi cấp trực tiếp hoặc ủy quyền', () => {
  const grants = [
    { permission: 'session.read', scope: 'assigned', sessionId: 'S' },
  ] as const;
  const local = { grants: [...grants] };
  for (const [i, ctx] of [
    local,
    ...['LMS', 'HRM'].map((subject) =>
      delegation(JSON.stringify({ subject, grants }), grants),
    ),
  ].entries()) {
    const principal = {
      ...actor(1),
      sourceId: i + 1,
      grants: ctx.grants,
      permissions: [],
    };
    expect(ctx.grants).toEqual(grants);
    expect(has(principal, 'session.read', 'assigned')).toBe(true);
    expect(has(principal, 'session.read', 'all')).toBe(false);
    expect(has(principal, 'session.cancel')).toBe(false);
  }
});
