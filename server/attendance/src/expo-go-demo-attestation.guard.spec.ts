import {
  assertExpoGoDemoAttestationBypassAllowed,
  isExpoGoDemoAttestationBypassEnabled,
} from './expo-go-demo-attestation.guard';

describe('Expo Go demo attestation guard', () => {
  it('enables the bypass only in development when explicitly configured', () => {
    expect(isExpoGoDemoAttestationBypassEnabled('development', 'true')).toBe(
      true,
    );
    expect(isExpoGoDemoAttestationBypassEnabled('development', 'false')).toBe(
      false,
    );
    expect(isExpoGoDemoAttestationBypassEnabled('test', 'true')).toBe(false);
    expect(isExpoGoDemoAttestationBypassEnabled('production', 'true')).toBe(
      false,
    );
  });

  it('fails bootstrap when the bypass is enabled in production', () => {
    expect(() =>
      assertExpoGoDemoAttestationBypassAllowed('production', 'true'),
    ).toThrow(
      'ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS is forbidden when NODE_ENV=production',
    );
    expect(() =>
      assertExpoGoDemoAttestationBypassAllowed('production', 'false'),
    ).not.toThrow();
  });
});
