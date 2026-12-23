import { createPrivateKey, X509Certificate } from 'node:crypto';
import { resolveGoogleCredentials } from './google-credentials';

export function validateAttestationEnvironment(
  environment: NodeJS.ProcessEnv,
): string[] {
  const errors: string[] = [];
  validateGooglePlayIntegrity(environment, errors);
  validateAppleAppAttest(environment, errors);
  return errors;
}

function validateGooglePlayIntegrity(
  environment: NodeJS.ProcessEnv,
  errors: string[],
): void {
  const packageName = environment.GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME?.trim();
  if (
    !packageName ||
    !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageName)
  ) {
    errors.push('GOOGLE_PLAY_INTEGRITY_PACKAGE_NAME is missing or invalid');
  }

  const credentialsResolution = resolveGoogleCredentials(environment);
  if (!credentialsResolution.ok) {
    errors.push(
      'Google service-account credentials are missing or unreadable',
    );
    return;
  }

  let credentials: unknown;
  try {
    credentials = JSON.parse(credentialsResolution.credentialsJson);
  } catch {
    errors.push('Google service-account credentials JSON is not valid');
    return;
  }
  if (
    typeof credentials !== 'object' ||
    credentials === null ||
    Array.isArray(credentials)
  ) {
    errors.push(
      'GOOGLE_APPLICATION_CREDENTIALS_JSON must be a service account object',
    );
    return;
  }

  const serviceAccount = credentials as Record<string, unknown>;
  if (serviceAccount.type !== 'service_account') {
    errors.push('Google credentials type must be service_account');
  }
  if (
    typeof serviceAccount.project_id !== 'string' ||
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(serviceAccount.project_id)
  ) {
    errors.push('Google service account project_id is missing or invalid');
  }
  if (
    typeof serviceAccount.client_email !== 'string' ||
    !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(
      serviceAccount.client_email,
    )
  ) {
    errors.push('Google service account client_email is missing or invalid');
  }
  if (
    typeof serviceAccount.private_key !== 'string' ||
    !serviceAccount.private_key.includes('PRIVATE KEY')
  ) {
    errors.push('Google service account private_key is missing or invalid');
  } else {
    try {
      const privateKey = createPrivateKey(
        serviceAccount.private_key.replace(/\\n/g, '\n'),
      );
      if (privateKey.asymmetricKeyType !== 'rsa') {
        errors.push('Google service account private_key must be an RSA key');
      }
    } catch {
      errors.push('Google service account private_key is not a valid PEM key');
    }
  }
}

function validateAppleAppAttest(
  environment: NodeJS.ProcessEnv,
  errors: string[],
): void {
  const appId = environment.APPLE_APP_ATTEST_APP_ID?.trim();
  if (!appId || !/^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/.test(appId)) {
    errors.push('APPLE_APP_ATTEST_APP_ID is missing or invalid');
  }

  const configuredEnvironment =
    environment.APPLE_APP_ATTEST_ENVIRONMENT?.trim() || 'production';
  if (
    configuredEnvironment !== 'development' &&
    configuredEnvironment !== 'production'
  ) {
    errors.push(
      'APPLE_APP_ATTEST_ENVIRONMENT must be development or production',
    );
  }

  const rootPem = environment.APPLE_APP_ATTEST_ROOT_CA_PEM?.replace(
    /\\n/g,
    '\n',
  ).trim();
  if (!rootPem) {
    errors.push('APPLE_APP_ATTEST_ROOT_CA_PEM is missing');
    return;
  }
  if (
    !/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(
      rootPem,
    )
  ) {
    errors.push(
      'APPLE_APP_ATTEST_ROOT_CA_PEM must contain one PEM certificate',
    );
    return;
  }

  try {
    const root = new X509Certificate(rootPem);
    const now = Date.now();
    if (
      !root.ca ||
      !root.checkIssued(root) ||
      !root.verify(root.publicKey) ||
      Date.parse(root.validFrom) > now ||
      Date.parse(root.validTo) < now
    ) {
      errors.push(
        'APPLE_APP_ATTEST_ROOT_CA_PEM must be a currently valid self-signed CA certificate',
      );
    }
  } catch {
    errors.push(
      'APPLE_APP_ATTEST_ROOT_CA_PEM is not a valid X.509 certificate',
    );
  }
}
