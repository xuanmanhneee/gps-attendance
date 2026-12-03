import { assertLoadTestModeAllowed } from './load-test-mode.guard';

describe('assertLoadTestModeAllowed', () => {
  it('blocks load-test mode in production', () => {
    expect(() => assertLoadTestModeAllowed('production', 'true')).toThrow(
      'LOAD_TEST_MODE is forbidden when NODE_ENV=production',
    );
  });

  it('allows production when load-test mode is disabled', () => {
    expect(() => assertLoadTestModeAllowed('production', 'false')).not.toThrow();
  });

  it('allows the isolated test environment', () => {
    expect(() => assertLoadTestModeAllowed('test', 'true')).not.toThrow();
  });
});
