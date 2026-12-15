import { afterEach, expect, it, vi } from 'vitest';
import { getStore } from '../lib/core/store';

const pg = vi.hoisted(() => ({ pools: 0, schemas: 0, failures: 0 }));
vi.mock('pg', () => ({
  Pool: class {
    constructor() { pg.pools++; }
    async query(sql: string) {
      if (sql.includes('CREATE TABLE') && ++pg.schemas <= pg.failures) {
        throw new Error('database not ready');
      }
      return { rows: [] };
    }
  },
}));

afterEach(() => { vi.unstubAllEnvs(); });

it.each([0, 1, 2])('shares initialization and recovers after %i failures', async (failures) => {
  Object.assign(pg, { pools: 0, schemas: 0, failures });
  vi.stubEnv('DATABASE_URL', 'postgres://127.0.0.1/ch4t_qa_' + failures);
  const store = getStore();
  const wave = () => Array.from({ length: 8 }, () => store.getKv('health'));
  const first = store.getKv('health');
  if (failures) await expect(first).rejects.toThrow('database not ready');
  else await expect(first).resolves.toBeNull();
  for (let i = 1; i < failures; i++) {
    const results = await Promise.allSettled(wave());
    expect(results.every(r => r.status === 'rejected' && r.reason.message === 'database not ready')).toBe(true);
  }
  expect(await Promise.all(wave())).toEqual(Array(8).fill(null));
  expect(await store.getKv('health')).toBeNull();
  expect(pg).toEqual({ pools: 1, schemas: failures + 1, failures });
});
