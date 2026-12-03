export function assertLoadTestModeAllowed(
  nodeEnv = process.env.NODE_ENV,
  loadTestMode = process.env.LOAD_TEST_MODE,
): void {
  if (nodeEnv === 'production' && loadTestMode === 'true') {
    throw new Error('LOAD_TEST_MODE is forbidden when NODE_ENV=production');
  }
}
