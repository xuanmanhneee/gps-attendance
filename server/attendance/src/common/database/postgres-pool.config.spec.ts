import { parsePostgresPoolMax } from './postgres-pool.config';

describe('parsePostgresPoolMax', () => {
  it('defaults to the conservative Small pool size', () => {
    expect(parsePostgresPoolMax(undefined)).toBe(2);
  });
});
