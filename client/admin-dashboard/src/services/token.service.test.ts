import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { tokenService } from './token.service.ts';

const createStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
};

describe('tokenService', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: createStorage(),
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: createStorage(),
    });
  });

  it('keeps access tokens in memory and stores no token in browser storage', () => {
    tokenService.set('access', false);

    assert.equal(tokenService.get(), 'access');
    assert.equal(sessionStorage.getItem('token'), null);
    assert.equal(sessionStorage.getItem('refreshToken'), null);
    assert.equal(sessionStorage.getItem('adminAuthSession'), 'cookie');
    assert.equal(localStorage.getItem('token'), null);
    assert.equal(tokenService.getRefresh(), 'cookie');
  });

  it('remembers only a marker and removes it on logout', () => {
    tokenService.set('access', true);

    assert.equal(localStorage.getItem('token'), null);
    assert.equal(localStorage.getItem('refreshToken'), null);
    assert.equal(localStorage.getItem('adminAuthSession'), 'cookie');
    assert.equal(sessionStorage.getItem('token'), null);

    tokenService.remove();
    assert.equal(tokenService.get(), null);
    assert.equal(tokenService.getRefresh(), null);
  });

  it('removes legacy browser-stored tokens when setting a session', () => {
    localStorage.setItem('token', 'legacy-access');
    localStorage.setItem('refreshToken', 'legacy-refresh');
    tokenService.set('new-access');

    assert.equal(tokenService.get(), 'new-access');
    assert.equal(tokenService.getRefresh(), 'cookie');
    assert.equal(localStorage.getItem('token'), null);
  });

  it('replaces access tokens in memory only', () => {
    tokenService.set('access');
    tokenService.replace('new-access');

    assert.equal(tokenService.get(), 'new-access');
    assert.equal(sessionStorage.getItem('token'), null);
    assert.equal(sessionStorage.getItem('refreshToken'), null);
  });
});
