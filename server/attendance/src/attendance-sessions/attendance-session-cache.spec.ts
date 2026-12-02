import {
  NO_LECTURER_VERIFICATION,
  parseLecturerVerification,
  serializeLecturerVerification,
} from './attendance-session-cache';

describe('lecturer verification compact cache format', () => {
  it('round-trips an anchor without JSON serialization', () => {
    const verification = {
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 6.5,
      verifiedAt: new Date('2026-12-02T10:00:00.000Z'),
    };
    const serialized = serializeLecturerVerification(verification);

    expect(serialized).toBe('11.95|108.44|6.5|2026-12-02T10:00:00.000Z');
    expect(parseLecturerVerification(serialized)).toEqual(verification);
  });

  it('represents no verified anchor with a compact sentinel', () => {
    expect(serializeLecturerVerification(null)).toBe(
      NO_LECTURER_VERIFICATION,
    );
    expect(parseLecturerVerification(NO_LECTURER_VERIFICATION)).toBeNull();
    expect(
      parseLecturerVerification('{"verifiedAt":null}'),
    ).toBeNull();
  });

  it('rejects malformed or invalid anchor data', () => {
    expect(() => parseLecturerVerification('not-an-anchor')).toThrow(
      'Cached lecturer verification is invalid',
    );
  });
});
