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
