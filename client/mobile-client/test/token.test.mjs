import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const storage = new URL('../src/services/storage.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    return specifier === './storage'
      ? { url: storage, shortCircuit: true }
      : next(specifier, context);
  },
  load(url, context, next) {
    if (url !== storage) return next(url, context);
    return {
      shortCircuit: true,
      format: 'module',
      source: `
      const store = new Map();
      export const setStored = async (key,value) => store.set(key,value);
      export const getStored = async key => store.get(key);
      export const deleteStored = async key => store.delete(key);
    `,
    };
  },
});

test('chỉ khôi phục phiên đã ghi nhớ, kể cả sau khi xoay token và đổi tài khoản', async () => {
  const first = await import('../src/services/token.ts?first');
  const a = { accessToken: 'a', refreshToken: 'r1' };
  const b = { accessToken: 'b', refreshToken: 'r2' };
  await first.saveTokens(a, true);
  const version = first.getSessionVersion();
  await first.saveTokens(b);
  assert.equal(first.getSessionVersion(), version);
  const next = await import('../src/services/token.ts?restart');
  assert.deepEqual(await next.restoreTokens(), b);
  await next.saveTokens(a, false);
  await next.saveTokens(b);
  assert.equal(next.getAccessToken(), 'b');
  assert.equal(await first.restoreTokens(), null);
  await next.saveTokens(a, true);
  await Promise.all([next.saveTokens(b), next.removeTokens()]);
  assert.equal(next.getAccessToken(), null);
  assert.equal(await first.restoreTokens(), null);
});
