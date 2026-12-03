import { EXPO_GO_DEMO_ATTESTATION_TOKEN } from '@gps-attendance/shared';
import { IntegrityCheck } from './integrity.check';

describe('IntegrityCheck', () => {
  it('does not treat the Expo Go demo marker as verified hardware integrity', () => {
    expect(
      new IntegrityCheck().evaluate({
        integrityToken: EXPO_GO_DEMO_ATTESTATION_TOKEN,
      }),
    ).toEqual({ coefficient: 0.5 });
  });
});
