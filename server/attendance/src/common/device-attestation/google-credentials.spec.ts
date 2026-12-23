import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveGoogleCredentials } from './google-credentials';

describe('resolveGoogleCredentials', () => {
  it('prefers inline JSON credentials', () => {
    const result = resolveGoogleCredentials({
      GOOGLE_APPLICATION_CREDENTIALS_JSON: '{"type":"service_account"}',
      GOOGLE_APPLICATION_CREDENTIALS: '/missing.json',
    });

    expect(result).toEqual({
      ok: true,
      credentialsJson: '{"type":"service_account"}',
    });
  });

  it('reads Google Application Credentials from a file', () => {
    const directory = mkdtempSync(join(tmpdir(), 'gps-attendance-'));
    const credentialsPath = join(directory, 'credentials.json');
    writeFileSync(credentialsPath, '{"type":"service_account"}');

    try {
      expect(
        resolveGoogleCredentials({
          GOOGLE_APPLICATION_CREDENTIALS: credentialsPath,
        }),
      ).toEqual({
        ok: true,
        credentialsJson: '{"type":"service_account"}',
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('reports an unreadable credentials file', () => {
    expect(
      resolveGoogleCredentials({
        GOOGLE_APPLICATION_CREDENTIALS: '/missing/gps-attendance.json',
      }),
    ).toEqual({ ok: false, reason: 'unreadable' });
  });
});
