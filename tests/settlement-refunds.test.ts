import { randomUUID } from 'node:crypto';
import * as clover from '@/lib/clover/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getStore } from '@/lib/core/store';
import { importSettlements, recentSettlements } from '@/lib/domain/settlements';
import { connect, fakeClover, MID } from './helpers';

const header = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids';
const row = (refunds: number, payments = 'P1', id = 'S1') => {
  const gross = 3000 * payments.split(';').length;
  return [id, '2026-12-01', 'CAD', gross, 0, refunds, 0, gross - refunds, payments].join(',');
};
const statement = (...rows: string[]) => [header, ...rows].join('\n');
const refund = { id: 'R1', amount: 500 };

async function setup(payments: Record<string, unknown>) {
  const calls = fakeClover([url => {
    const id = /\/payments\/([^/]+)$/.exec(url.pathname)?.[1];
    if (id && id in payments) return { id, result: 'SUCCESS', amount: 3000, refunds: payments[id] };
  }]);
  await connect();
  return calls;
}

async function expectNoWrites() {
  expect(await recentSettlements(MID)).toEqual([]);
  expect(await getStore().list('settlement_allocations', { merchantId: MID })).toEqual([]);
}

afterEach(() => vi.unstubAllGlobals());

describe('refund identity in settlement verification', () => {
  it('rejects an inflated statement even when Clover repeats the same refund', async () => {
    await setup({ P1: { elements: [refund, { ...refund }] } });
    await expect(importSettlements(MID, statement(row(1000)))).rejects.toThrow(/refunds do not match/);
    await expectNoWrites();
  });

  it('counts the refund once, accepts the correct net and preserves idempotency', async () => {
    const calls = await setup({ P1: { elements: [refund, { ...refund, voided: false, tipAmount: 0, payment: { id: 'P1' } }] } });
    const csv = statement(row(500));
    const result = await importSettlements(MID, csv);
    expect(result.settlements[0]).toMatchObject({ refundsCents: 500, netCents: 2500 });
    expect(await importSettlements(MID, csv)).toMatchObject({ imported: 0, unchanged: 1 });
    expect(calls.filter(c => c.path.endsWith('/payments/P1')).map(c => c.method)).toEqual(['GET']);
  });

  it.each([[550, 'settled'], [500, 'sales']] as const)('counts the tip once for %i cents (%s)', async (amount, basis) => {
    const tipped = { ...refund, tipAmount: 50 };
    await setup({ P1: [tipped, { ...tipped }] });
    const result = await importSettlements(MID, statement(row(amount)));
    expect(result.settlements[0].refundsBasis).toBe(basis);
  });

  it('keeps equal amounts when the identifiers differ or are unavailable', async () => {
    await setup({ P1: [refund, { ...refund, id: 'R2' }, { amount: 500 }, { amount: 500 }] });
    expect((await importSettlements(MID, statement(row(2000)))).imported).toBe(1);
  });

  it.each([
    ['amount', { ...refund, amount: 400 }, 900],
    ['tip', { ...refund, tipAmount: 50 }, 1000],
    ['void status', { ...refund, voided: true }, 500],
  ] as const)('rejects contradictory %s for the same refund', async (_, duplicate, total) => {
    await setup({ P1: [refund, duplicate] });
    await expect(importSettlements(MID, statement(row(total)))).rejects.toThrow(/conflicting.*refund/i);
    await expectNoWrites();
  });

  it('excludes repeated voided refunds', async () => {
    const voided = { ...refund, voided: true };
    await setup({ P1: [voided, voided] });
    expect((await importSettlements(MID, statement(row(0)))).imported).toBe(1);
  });

  it.each([
    { ...refund, payment: { id: 'P2' } },
    { ...refund, voided: 'false' },
    { ...refund, id: '  ' },
    { ...refund, id: 42 },
  ])('rejects inconsistent refund metadata %j', async value => {
    await setup({ P1: [value] });
    await expect(importSettlements(MID, statement(row(500)))).rejects.toThrow(/refund/i);
    await expectNoWrites();
  });

  it('refuses a refund attributed to two payments in a concurrent lookup batch', async () => {
    await setup({ P1: [refund], P2: [refund] });
    await expect(importSettlements(MID, statement(row(1000, 'P1;P2')))).rejects.toThrow(/refund.*payment/i);
    await expectNoWrites();
  });

  it('rejects cross-row duplicates before writing, and does not leak state into a corrected retry', async () => {
    await setup({ P1: [refund], P2: [refund] });
    await expect(importSettlements(MID, statement(row(500), row(500, 'P2', 'S2')))).rejects.toThrow(/refund.*payment/i);
    await expectNoWrites();
    expect((await importSettlements(MID, statement(row(500, 'P2', 'S2')))).imported).toBe(1);
  });
});

const testUrl = process.env.SETTLEMENT_TEST_DATABASE_URL;

it.skipIf(!testUrl)('PostgreSQL persists only the correct refund total and one allocation after a rejected file', async () => {
  const mid = 'test-' + randomUUID();
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = testUrl;
  const store = getStore();
  const lookup = vi.spyOn(clover, 'cloverGet').mockResolvedValue({
    ok: true, status: 200, json: { id: 'P1', result: 'SUCCESS', amount: 3000, refunds: { elements: [refund, refund] } },
  });
  try {
    await expect(importSettlements(mid, statement(row(1000)))).rejects.toThrow(/refunds do not match/);
    expect(await store.merchantCounts(mid)).toEqual({});
    const corrected = statement(row(500));
    expect((await importSettlements(mid, corrected)).imported).toBe(1);
    expect((await importSettlements(mid, corrected)).unchanged).toBe(1);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(await store.merchantCounts(mid)).toEqual({ settlements: 1, settlement_allocations: 1 });
    expect(await recentSettlements(mid)).toMatchObject([{ refundsCents: 500, netCents: 2500 }]);
  } finally {
    lookup.mockRestore();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    await store.purgeMerchant(mid);
  }
}, 30_000);
