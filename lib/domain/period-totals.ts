// Accounting reports must cover the full period. The shared store's PostgreSQL
// list() intentionally returns at most 10,000 documents, even when dates tie.
import { Pool } from 'pg';
import { getStore } from '../core/store';
import { localDayRange } from '../core/time';

type Collection = 'platform_orders' | 'gift_movements';
type Group = { key: string; count: number; cents: number; first: string; last: string };

export function exactInteger(n: number): number {
  if (!Number.isSafeInteger(n)) throw new Error('Report contains an invalid or unsafe integer.');
  return n;
}

let pool: Pool | undefined;
let poolUrl: string | undefined;
function reportPool(url: string): Pool {
  if (!pool || poolUrl !== url) {
    if (pool) void pool.end();
    pool = new Pool({ connectionString: url, max: 2, allowExitOnIdle: true });
    poolUrl = url;
  }
  return pool;
}

export async function periodTotals(collection: Collection, mid: string, from: string, to: string): Promise<Group[]> {
  if (!mid) throw new Error('A merchant is required for a report.');
  const since = new Date(localDayRange(from)[0]).toISOString();
  const until = new Date(localDayRange(to)[1]).toISOString();
  const platform = collection === 'platform_orders';
  const groupField = platform ? 'channel' : 'kind';
  const centsField = platform ? 'totalCents' : 'amountCents';
  const store = getStore();
  const url = process.env.DATABASE_URL?.trim();

  if (url) {
    await store.getKv('health'); // Ensure the shared schema exists, including on first use.
    // One statement, one snapshot. Reject incomplete amounts rather than letting SUM ignore NULL.
    const result = await reportPool(url).query(`
      SELECT data ->> $5::text AS key, count(*) AS count, min(at) AS first, max(at) AS last,
             sum((data ->> $6::text)::numeric) AS cents,
             count(*) FILTER (WHERE jsonb_typeof(data -> $6::text) IS DISTINCT FROM 'number'
               OR (data ->> $6::text) !~ '^-?[0-9]+$'
               OR abs((data ->> $6::text)::numeric) > 9007199254740991) AS invalid
        FROM app_docs
       WHERE collection = $1 AND merchant_id = $2 AND at >= $3 AND at < $4
         AND ($1 <> 'platform_orders' OR coalesce(data ->> 'status', '') NOT IN ('failed','cancelled'))
       GROUP BY 1 ORDER BY max(at) DESC`, [collection, mid, since, until, groupField, centsField]);
    return result.rows.map(r => {
      if (Number(r.invalid) || typeof r.key !== 'string') throw new Error('Invalid report data.');
      return { key: r.key, count: exactInteger(Number(r.count)), cents: exactInteger(Number(r.cents)),
        first: r.first.toISOString(), last: r.last.toISOString() };
    });
  }

  // The development store is in memory and does not cap the requested limit.
  const rows = await store.list<Record<string, unknown>>(collection, { merchantId: mid, since, until, limit: Number.MAX_SAFE_INTEGER });
  const groups = new Map<string, Group>();
  for (const { at, data } of rows) {
    if (platform && (data.status === 'failed' || data.status === 'cancelled')) continue;
    const key = data[groupField];
    const cents = data[centsField];
    if (typeof key !== 'string' || typeof cents !== 'number') throw new Error('Invalid report data.');
    const group = groups.get(key) ?? { key, count: 0, cents: 0, first: at, last: at };
    group.count++;
    group.cents = exactInteger(group.cents + exactInteger(cents));
    if (at < group.first) group.first = at;
    if (at > group.last) group.last = at;
    groups.set(key, group);
  }
  return [...groups.values()];
}
