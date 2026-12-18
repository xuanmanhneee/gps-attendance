import { createHash, randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import type { PrismaClient } from '../src/prisma/generated/client';

export async function loadTokens(
  db: PrismaClient,
  jwt: JwtService,
  ids: number[],
  audience: 'dashboard.login' | 'mobile.login',
) {
  const accounts = await db.account.findMany({
    where: { userId: { in: ids }, status: 'active' },
    select: { id: true, userId: true },
  });
  if (accounts.length !== ids.length) throw new Error('Invalid load accounts');
  const sessions = accounts.map(({ id, userId }) => ({
    id: randomUUID(),
    accountId: id,
    userId,
    tokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
    expiresAt: new Date(Date.now() + 3600000),
    audience,
  }));
  await db.userAccess.createMany({
    data: ids.map((userId) => ({
      userId,
      permissions: [audience],
      grants: (audience === 'mobile.login'
        ? [
            'session.mine',
            'attendance.checkin',
            'device.register',
            'device.read',
          ]
        : [
            'session.mine',
            'session.create',
            'session.list',
            'session.read',
            'session.live',
            'session.finalize',
            'session.cancel',
            'session.update',
            'session.qr',
            'roster.criteria',
            'analytics.read',
          ]
      ).map((permission) => ({ permission, scope: 'own' })),
    })),
    skipDuplicates: true,
  });
  await db.refreshSession.createMany({
    data: sessions.map(({ userId, ...session }) => session),
  });
  return new Map(
    sessions.map(({ userId, id }) => [
      userId,
      jwt.sign({ sub: userId, ver: 2, sid: id }),
    ]),
  );
}
