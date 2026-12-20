import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayBook, rangeBooks, booksCsv } from '@/lib/domain/books';
import { journal, imbalance } from '@/lib/domain/journal';
import { findAnomalies } from '@/lib/domain/anomalies';
import { signSession, sessionCookieName } from '@/lib/core/session';
import { GET as report } from '@/app/api/reports/route';
import { GET as csv } from '@/app/api/reports/csv/route';
import { GET as entries } from '@/app/api/reports/journal/route';
import { connect, fakeClover, MID, json } from './helpers';

afterEach(() => vi.unstubAllGlobals());
const date = '2026-11-01';
const start = Date.parse('2026-11-01T04:00:00Z');
const end = Date.parse('2026-11-02T05:00:00Z');
const cash = { labelKey: 'com.clover.tender.cash' };
const card = { labelKey: 'com.clover.tender.credit_card' };
const refund = { id: 'R', amount: 235, createdTime: start, payment: { id: 'P', tender: card } };
function request(path: string, query = 'from=' + date) {
  const cookie = signSession({ merchantId: MID, employeeId: 'EMPLOYEE0001', role: 'manager', name: 'Test' })!;
  return new Request('https://app.example.ca/api/reports' + path + '?' + query, {
    headers: { cookie: sessionCookieName() + '=' + encodeURIComponent(cookie) },
  });
}

describe('refunds by local day', () => {
  it('counts a next-day refund once, across a 25-hour day with no sales', async () => {
    const calls = fakeClover([u => {
      const saleDay = u.searchParams.getAll('filter').includes('createdTime<' + start);
      if (u.pathname.endsWith('/payments')) return { elements: saleDay ?
        [{ id: 'P', amount: 900, tender: card, refunds: { elements: [refund] } }] : [] };
      if (u.pathname.endsWith('/refunds')) return { elements: [
        refund, refund, { ...refund, id: 'void', voided: true },
        { ...refund, id: 'tomorrow', createdTime: end },
        { ...refund, id: 'cash', createdTime: end - 1, amount: 50, overrideMerchantTender: cash },
      ] };
    }]);
    await connect();
    const result = await rangeBooks(MID, '2026-10-31', date, 31);
    if (!result.ok) throw new Error(result.error);
    const [sale, later] = result.days;
    expect(sale).toMatchObject({ payments: 1, refundsCents: 0, netSalesCents: 900 });
    expect(later).toMatchObject({ payments: 0, refundsCents: 285, netSalesCents: -285, received: { card: -235, cash: -50 } });
    expect(findAnomalies([later])).toContainEqual(expect.objectContaining({ kind: 'negative_cash' }));
    expect(imbalance(journal(result.days))).toEqual({ '4CC-2026-10-31': 0, '4CC-2026-11-01': 0 });
    expect(booksCsv(result.days)).toContain('2026-11-01,0,0.00,-2.85,0.00,0.00,0.00,0.00,2.85');
    const reads = calls.filter(c => c.path.endsWith('/refunds'));
    expect(reads.map(c => c.method)).toEqual(['GET', 'GET']);
    const params = new URLSearchParams(reads[1].search);
    expect(params.getAll('filter')).toEqual(['createdTime>=' + start, 'createdTime<' + end]);
    expect(params.get('expand')).toBe('payment,overrideMerchantTender');
  });

  it('uses the sale tender when the expanded refund payment has only its id', async () => {
    fakeClover([u => {
      if (u.pathname.endsWith('/payments')) return { elements: [{ id: 'P', amount: 900, tender: cash, refunds: { elements: [refund] } }] };
      if (u.pathname.endsWith('/refunds')) return { elements: [{ ...refund, payment: { id: 'P' } }] };
    }]);
    await connect();
    expect(await dayBook(MID, date)).toMatchObject({ ok: true, book: { refundsCents: 235, received: { cash: 665 } } });
  });

  it('uses all refund pages and classifies an unidentified tender separately', async () => {
    fakeClover([u => {
      if (u.pathname.endsWith('/refunds')) return { elements: u.searchParams.get('offset') === '0'
        ? Array.from({ length: 1000 }, (_, i) => ({ ...refund, id: String(i), amount: 1 }))
        : [{ ...refund, payment: { id: 'old' } }] };
    }]);
    await connect();
    expect(await dayBook(MID, date)).toMatchObject({ ok: true, book: { refundsCents: 1235, received: { card: -1000, other: -235 } } });
  });

  it.each([{}, { elements: [null] }, { elements: [{ ...refund, amount: 2.5 }] },
    { elements: [refund, { ...refund, amount: 100 }] }, { elements: [{ ...refund, createdTime: null }] },
  ])('refuses malformed or conflicting refunds %#', async body => {
    fakeClover([u => u.pathname.endsWith('/refunds') ? body : undefined]);
    await connect();
    expect(await dayBook(MID, date)).toMatchObject({ ok: false });
  });

  it('returns a consistent refund-only day on all three authenticated routes', async () => {
    fakeClover([u => u.pathname.endsWith('/refunds') ? { elements: [refund] } : undefined]);
    await connect();
    expect(await (await report(request(''))).json()).toMatchObject({ days: [{ date, refundsCents: 235 }] });
    expect(await (await csv(request('/csv'))).text()).toContain('2026-11-01,0,0.00,-2.35');
    const lines = await (await entries(request('/journal'))).text();
    expect(lines).toMatch(/CARD_RECEIVABLE,.*,,2\.35/);
    expect(lines).toMatch(/SALES,.*,2\.35,/);
  });

  it('never returns a partial CSV when Clover refuses the refund read', async () => {
    fakeClover([u => u.pathname.endsWith('/refunds') ? json({}, 403) : undefined]);
    await connect();
    for (const response of [await csv(request('/csv')), await entries(request('/journal'))]) {
      expect(response.ok).toBe(false);
      expect(response.headers.has('content-disposition')).toBe(false);
      expect(await response.text()).toContain('refunds');
    }
  });

  it('rejects an impossible date and 401 inclusive days before reading Clover data', async () => {
    const calls = fakeClover();
    await connect();
    expect(await rangeBooks(MID, '2024-02-30', '2024-03-01', 31)).toMatchObject({ ok: false });
    expect(await rangeBooks(MID, '2024-01-01', '2025-02-04', 400)).toMatchObject({ ok: false, error: expect.stringContaining('400') });
    expect(calls.filter(c => /\/(payments|refunds)$/.test(c.path))).toHaveLength(0);
  });
});
