// Settlement import against a fake Clover: payments are verified read-only, tips are understood, nothing is half-saved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importSettlements, recentSettlements } from '@/lib/domain/settlements';
import { MID, connect, fakeClover } from './helpers';

const HEADER = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids';
const payments: Record<string, any> = {
  P1: { id: 'P1', result: 'SUCCESS', amount: 5000, tipAmount: 700, refunds: { elements: [] } },
  P2: { id: 'P2', result: 'SUCCESS', amount: 3000, refunds: { elements: [{ amount: 1000 }, { amount: 345, tipAmount: 5, voided: true }] } },
  P3: { id: 'P3', result: 'FAIL', amount: 2000 },
};
let calls: ReturnType<typeof fakeClover>;

beforeEach(async () => {
  calls = fakeClover([(url) => {
    const m = /\/v3\/merchants\/[A-Z0-9]+\/payments\/([A-Za-z0-9]+)$/.exec(url.pathname);
    if (!m) return undefined;
    return payments[m[1]] ?? new Response('{"message":"Not Found"}', { status: 404 });
  }]);
  await connect();
});
afterEach(() => vi.unstubAllGlobals());

describe('settlement import — verification against Clover', () => {
  it('matches a processor statement that includes tips (amount + tip), and records the basis', async () => {
    // P1 5000 + tip 700 = 5700; P2 3000. Gross with tips = 8700; refunds 1000.
    const csv = [HEADER, 'dep-1,2026-12-01,CAD,8700,200,1000,0,7500,P1;P2'].join('\n');
    const r = await importSettlements(MID, csv);
    expect(r).toMatchObject({ imported: 1, unchanged: 0 });
    expect(r.settlements[0]).toMatchObject({ grossBasis: 'settled', refundsBasis: 'settled', status: 'payments_matched' });
    expect(calls.every((c) => c.method === 'GET' || c.path === '/oauth/v2/token')).toBe(true); // read-only toward Clover
  });

  it('also accepts a statement built on sales amounts without tips', async () => {
    const csv = [HEADER, 'dep-2,2026-12-01,CAD,8000,0,1000,0,7000,P1;P2'].join('\n');
    const r = await importSettlements(MID, csv);
    expect(r.settlements[0].grossBasis).toBe('sales');
  });

  it('is idempotent on re-import and refuses a changed row with the same settlement id', async () => {
    const csv = [HEADER, 'dep-3,2026-12-01,CAD,8700,200,1000,0,7500,P1;P2'].join('\n');
    await importSettlements(MID, csv);
    expect(await importSettlements(MID, csv)).toMatchObject({ imported: 0, unchanged: 1 });
    await expect(importSettlements(MID, [HEADER, 'dep-3,2026-12-01,CAD,8700,300,1000,0,7400,P1;P2'].join('\n'))).rejects.toThrow(/different source data/);
  });

  it('refuses a payment already allocated to another settlement', async () => {
    await importSettlements(MID, [HEADER, 'dep-4,2026-12-01,CAD,5700,0,0,0,5700,P1'].join('\n'));
    await expect(importSettlements(MID, [HEADER, 'dep-5,2026-12-02,CAD,5700,0,0,0,5700,P1'].join('\n'))).rejects.toThrow(/already allocated/);
  });

  it('saves nothing when one row of the file fails (gross mismatch, failed or unknown payment)', async () => {
    const csv = [HEADER, 'ok-1,2026-12-01,CAD,5700,0,0,0,5700,P1', 'bad-1,2026-12-01,CAD,9999,0,1000,0,8999,P2'].join('\n');
    await expect(importSettlements(MID, csv)).rejects.toThrow(/does not match/);
    await expect(importSettlements(MID, [HEADER, 'bad-2,2026-12-01,CAD,2000,0,0,0,2000,P3'].join('\n'))).rejects.toThrow(/not a verified successful payment/);
    await expect(importSettlements(MID, [HEADER, 'bad-3,2026-12-01,CAD,2000,0,0,0,2000,NOPE'].join('\n'))).rejects.toThrow(/could not be verified/);
    expect(await recentSettlements(MID)).toEqual([]);
  });
});

it('commits each payment once when two settlement uploads race', async () => {
  const csv = (id: string) => [HEADER, id + ',2026-12-01,CAD,5700,0,0,0,5700,P1'].join('\n');
  const results = await Promise.allSettled([importSettlements(MID, csv('one')), importSettlements(MID, csv('two'))]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
  expect(await recentSettlements(MID)).toHaveLength(1);
});
