import { Pool } from 'pg';
import { InstrumentedPgPool } from './postgres-pool';

type PoolConnectCallback = Parameters<Pool['connect']>[0];

describe('InstrumentedPgPool', () => {
  it('forwards callback-based connection requests', async () => {
    const pool = new InstrumentedPgPool({
      connectionString: 'postgresql://test:test@localhost:5432/test',
    });
    const release = jest.fn();
    const callback = jest.fn();
    const connectSpy = jest.spyOn(Pool.prototype, 'connect');
    connectSpy.mockImplementation((poolCallback: PoolConnectCallback) => {
      poolCallback(undefined, undefined, release);
    });

    pool.connect(callback);

    expect(connectSpy).toHaveBeenCalledWith(expect.any(Function));
    expect(callback).toHaveBeenCalledWith(undefined, undefined, release);

    connectSpy.mockRestore();
    await pool.end();
  });
});
