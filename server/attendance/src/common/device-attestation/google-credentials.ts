import { readFileSync } from 'node:fs';

export type GoogleCredentialsResolution =
  | { ok: true; credentialsJson: string }
  | { ok: false; reason: 'missing' | 'empty' | 'unreadable' };

export function resolveGoogleCredentials(
  environment: NodeJS.ProcessEnv,
): GoogleCredentialsResolution {
  const credentialsJson =
    environment.GOOGLE_APPLICATION_CREDENTIALS_JSON?.trim();
  if (credentialsJson) {
    return { ok: true, credentialsJson };
  }

  const credentialsPath =
    environment.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (!credentialsPath) {
    return { ok: false, reason: 'missing' };
  }

  try {
    const fileJson = readFileSync(credentialsPath, 'utf8').trim();
    return fileJson
      ? { ok: true, credentialsJson: fileJson }
      : { ok: false, reason: 'empty' };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}
