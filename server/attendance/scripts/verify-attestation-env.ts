import { validateAttestationEnvironment } from '../src/common/device-attestation/attestation-environment.validator';

const errors = validateAttestationEnvironment(process.env);

if (errors.length > 0) {
  console.error('Attestation environment validation failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(
    'Attestation environment variables are present and structurally valid. Provider connectivity and real-device token verification are not tested by this command.',
  );
}
