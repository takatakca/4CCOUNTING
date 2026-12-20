import { Pool } from 'pg';
import { getStore } from '../core/store';

// Suite timestamps must identify an instant. Date.parse alone normalizes February 30.
export function eventTime(value: unknown): string | null {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const day = value.slice(0, 10);
  if (!Number.isFinite(Date.parse(value)) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day) return null;
  return new Date(value).toISOString();
}

// Convert dollars without binary rounding. A missing field is handled by the caller.
export function orderCents(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(value));
  if (!match) return null;
  const cents = Number(match[1] + match[2] + (match[3] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

type Change<T> = (previous: T | null) => { data: T; at: string } | boolean;
let memoryQueue = Promise.resolve();
let pool: Pool | undefined;
let poolUrl: string | undefined;

// Read and decide under a document lock. true acknowledges an unchanged event, false rejects it.
// The existing app_docs key also covers two simultaneous first deliveries.
export async function updateMovement<T>(
  collection: 'platform_orders' | 'gift_movements', mid: string, reference: string, change: Change<T>,
): Promise<boolean> {
  const id = mid + ':' + reference;
  const store = getStore();
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    const pending = memoryQueue.then(async () => {
      const current = await store.get<T>(collection, id);
      if (current && current.merchantId !== mid) return false;
      const next = change(current?.data ?? null);
      if (typeof next === 'boolean') return next;
      await store.put(collection, id, mid, next.data, next.at);
      return true;
    });
    memoryQueue = pending.then(() => {}, () => {});
    return pending;
  }

  await store.getKv('health'); // Initialize the shared schema on the first request.
  if (!pool || poolUrl !== url) {
    if (pool) void pool.end();
    pool = new Pool({ connectionString: url, max: 2, allowExitOnIdle: true });
    poolUrl = url;
  }
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [collection + ':' + id]);
    const { rows: [current] } = await db.query(
      'SELECT merchant_id, data FROM app_docs WHERE collection=$1 AND id=$2 FOR UPDATE', [collection, id]);
    const next = current && current.merchant_id !== mid ? false : change(current?.data ?? null);
    if (typeof next !== 'boolean') {
      const saved = await db.query(
        'INSERT INTO app_docs (collection,id,merchant_id,at,data) VALUES ($1,$2,$3,$4,$5) ' +
        'ON CONFLICT (collection,id) DO UPDATE SET at=EXCLUDED.at,data=EXCLUDED.data,updated_at=now() ' +
        'WHERE app_docs.merchant_id=EXCLUDED.merchant_id', [collection, id, mid, next.at, next.data]);
      if (saved.rowCount !== 1) throw new Error('Suite accounting record ownership mismatch.');
    }
    await db.query('COMMIT');
    return next !== false;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
}
