import { Client } from 'pg';
import { platformTotals, PLATFORM } from '@/lib/domain/books';
import { giftSummary, GIFT_MOVEMENTS } from '@/lib/domain/giftcards';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { getStore } from '@/lib/core/store';
import { storeVerifiedSettlements } from '@/lib/domain/settlement-storage';
import type { SettlementRecord } from '@/lib/domain/settlements';

const testUrl = process.env.SETTLEMENT_TEST_DATABASE_URL;

it.skipIf(!testUrl)('PostgreSQL commits an import once and rolls back the whole file on an allocation conflict', async () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = testUrl;
  const mid = 'test-' + randomUUID();
  const store = getStore();
  function record(id: string, payment: string): SettlementRecord {
    return {
      settlementId: id, paymentIds: [payment], settledAt: '2026-12-01', currency: 'CAD',
      grossCents: 100, netCents: 100, feesCents: 0, adjustmentsCents: 0, refundsCents: 0,
      status: 'payments_matched', verifiedAt: '2026-12-02T12:00:00Z', sourceSha256: 'fixture', rowSha256: id,
    };
  }
  try {
    await store.merchantCounts(mid); // Bootstrap the existing app schema, as the import route does.
    const original = record('original', 'p1');
    const results = await Promise.all([storeVerifiedSettlements(mid, [original]), storeVerifiedSettlements(mid, [original])]);
    expect(results.map(r => r.length).sort()).toEqual([0, 1]);
    await expect(storeVerifiedSettlements(mid, [record('valid', 'p2'), record('conflict', 'p1')])).rejects.toThrow(/already allocated/);
    expect(await store.merchantCounts(mid)).toEqual({ settlements: 1, settlement_allocations: 1 });
    expect((await store.get('settlements', mid + ':original'))?.data).toEqual(original);
  } finally {
    await store.purgeMerchant(mid);
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
}, 30_000);

// Keep PostgreSQL tests together so a fresh database bootstraps the shared schema only once.
it.skipIf(!testUrl)('PostgreSQL reports every movement and order, including identical timestamps beyond the list cap', async () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = testUrl;
  const mid = 'period-' + randomUUID();
  const other = mid + '-other';
  const store = getStore();
  const db = new Client({ connectionString: testUrl });
  const date = '2026-11-01'; // Montréal, 25-hour day
  const start = '2026-11-01T04:00:00.000Z';
  const last = '2026-11-02T04:59:59.999Z';
  const end = '2026-11-02T05:00:00.000Z';
  try {
    await store.merchantCounts(mid);
    await db.connect();
    // Even if timestamps tie, the events have distinct keys and must all count.
    for (const [collection, data] of [
      [PLATFORM, { channel: 'delivery', status: 'completed', totalCents: 25 }],
      [GIFT_MOVEMENTS, { kind: 'redeemed', amountCents: 5, at: last }],
    ] as const) {
      await db.query(`INSERT INTO app_docs (collection, id, merchant_id, at, data)
        SELECT $1, $2::text || ':' || n, $2, $3, $4 FROM generate_series(1,10001) n`,
      [collection, mid, last, data]);
    }
    for (const [who, at] of [[mid, start], [mid, end], [mid, '2026-11-01T03:59:59.999Z'], [other, start]]) {
      await store.put(PLATFORM, who + at, who, { channel: 'pickup', status: 'completed', totalCents: 700 }, at);
      await store.put(GIFT_MOVEMENTS, who + at, who, { kind: 'issued', amountCents: 5000, at }, at);
    }
    for (const status of ['failed', 'cancelled']) {
      await store.put(PLATFORM, mid + status, mid, { channel: 'delivery', status, totalCents: 900 }, last);
    }
    await store.put(GIFT_MOVEMENTS, mid + 'extra', mid, { kind: 'reloaded', amountCents: 40, at: last }, last);
    expect.soft(await platformTotals(mid, date, date)).toEqual([
      { channel: 'delivery', orders: 10001, totalCents: 250025 },
      { channel: 'pickup', orders: 1, totalCents: 700 },
    ]);
    expect.soft(await giftSummary(mid, date, date)).toEqual({
      issuedCents: 5000, reloadedCents: 40, redeemedCents: 50005, liabilityChangeCents: -44965,
      movements: 10003, first: start, last,
    });
    expect(await platformTotals(other, date, date)).toEqual([{ channel: 'pickup', orders: 1, totalCents: 700 }]);
    expect(await giftSummary(other, date, date)).toMatchObject({ issuedCents: 5000, movements: 1 });
    expect(await platformTotals(mid, '2026-11-03', '2026-11-03')).toEqual([]);
    expect(await giftSummary(mid, '2026-11-03', '2026-11-03')).toMatchObject({ movements: 0, first: null, last: null });
    await store.put(PLATFORM, mid + 'too-large', mid, { channel: 'delivery', totalCents: Number.MAX_SAFE_INTEGER }, last);
    await expect(platformTotals(mid, date, date)).rejects.toThrow(/unsafe integer/);
    await store.put(GIFT_MOVEMENTS, mid + 'missing', mid, { kind: 'issued', at: last }, last);
    await expect(giftSummary(mid, date, date)).rejects.toThrow(/Invalid report data/);
  } finally {
    await db.end();
    await store.purgeMerchant(mid);
    await store.purgeMerchant(other);
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
}, 30_000);
