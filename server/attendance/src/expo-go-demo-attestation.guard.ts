export function isExpoGoDemoAttestationBypassEnabled(
  nodeEnv = process.env.NODE_ENV,
  enabled = process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS,
): boolean {
  return (
    enabled === 'true' && (nodeEnv === undefined || nodeEnv === 'development')
  );
}

export function assertExpoGoDemoAttestationBypassAllowed(
  nodeEnv = process.env.NODE_ENV,
  enabled = process.env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS,
): void {
  if (nodeEnv === 'production' && enabled === 'true') {
    throw new Error(
      'ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS is forbidden when NODE_ENV=production',
    );
  }
}
