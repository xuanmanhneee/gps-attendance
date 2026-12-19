import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { RedisService } from '../../src/redis/redis.service';

const url = process.env.REDIS_BUFFER_TEST_URL;
(url ? it : it.skip)(
  'SCAN và Lua chỉ dùng key của prefix hiện tại',
  async () => {
    const key = 'attendance:buffer:' + randomUUID();
    const [x, y] = [1, 2].map(
      (id) =>
        new RedisService(new Redis(url!, { keyPrefix: key + ':' + id + ':' })),
    );
    try {
      await x.set(key, 'X');
      await y.set(key, 'Y');
      expect(await x.eval("return redis.call('GET',KEYS[1])", [key], [])).toBe(
        'X',
      );
      expect(await y.get(key)).toBe('Y');
      const keys: string[] = [];
      let cursor = '0';
      do {
        const [next, batch] = await x.scan(cursor, key, 100);
        keys.push(...batch);
        cursor = next;
      } while (cursor !== '0');
      expect(keys).toEqual([key]);
    } finally {
      await Promise.all(
        [x, y].map(async (db) => {
          await db.del(key);
          await db.onModuleDestroy();
        }),
      );
    }
  },
);
