import { generateUuidV7 } from './uuid-v7';

const UUID_V7_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('generateUuidV7', () => {
  it('produces valid RFC 9562 UUIDv7 strings with version 7 and RFC variant', () => {
    const id = generateUuidV7(1_767_000_000_000);
    expect(id).toMatch(UUID_V7_REGEX);
  });

  it('produces strictly ascending IDs within the same millisecond and across milliseconds', () => {
    const fixedMs = 1_767_000_000_123;
    const ids = Array.from({ length: 50 }, () => generateUuidV7(fixedMs));
    const later = generateUuidV7(fixedMs + 5);

    for (let i = 1; i < ids.length; i += 1) {
      expect(ids[i] > ids[i - 1]).toBe(true);
    }
    expect(later > ids[ids.length - 1]).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
