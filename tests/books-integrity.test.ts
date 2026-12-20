// Synthetic Clover responses only. Never exercise an actual merchant.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookDay, booksCsv, dayBook, rangeBooks } from '@/lib/domain/books';
import { journal, journalCsv } from '@/lib/domain/journal';
import { GET as report } from '@/app/api/reports/route';
import { GET as csv } from '@/app/api/reports/csv/route';
import { GET as entries } from '@/app/api/reports/journal/route';
import { signSession, sessionCookieName } from '@/lib/core/session';
import { connect, fakeClover, MID } from './helpers';

const date = '2026-11-01';
const start = Date.parse('2026-11-01T04:00:00Z');
const card = { label: 'Visa', labelKey: 'com.clover.tender.credit_card' };
const payment = { id: 'P', result: 'SUCCESS', amount: 1250, tender: card };
const maximum = Number.MAX_SAFE_INTEGER;

async function setup(payments: unknown[], refunds: unknown[] = []) {
  fakeClover([u => u.pathname.endsWith('/payments') ? { elements: payments } :
    u.pathname.endsWith('/refunds') ? { elements: refunds } : undefined]);
  await connect();
}
function request(path: string) {
  const cookie = signSession({ merchantId: MID, employeeId: 'EMPLOYEE0001', role: 'manager', name: 'Test' })!;
  return new Request('https://app.example.ca/api/reports' + path + '?from=' + date, {
    headers: { cookie: sessionCookieName() + '=' + encodeURIComponent(cookie) },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Clover report amount integrity', () => {
  it.each([
    { taxAmount: 'unreadable' }, { taxAmount: 2.5 }, { taxAmount: false },
    { taxAmount: maximum + 1 }, { tipAmount: '25' }, { tipAmount: 1.25 },
    { tipAmount: maximum + 1 }, { cashbackAmount: 0.5 }, { cashbackAmount: {} },
    { taxAmount: 100, taxRates: { unexpected: [] } },
    { taxAmount: 100, taxRates: { elements: [{ name: 'TPS', rate: '500000' }] } },
    { taxAmount: 100, taxRates: { elements: [{ name: 'TPS', rate: 1.5 }] } },
  ])('refuses invalid explicit amounts or rates %# instead of exporting a partial report', async fields => {
    await setup([{ ...payment, ...fields }]);
    expect(await dayBook(MID, date)).toMatchObject({ ok: false });
  });

  it('preserves missing optional amounts, explicit zero and null without inventing a tax', async () => {
    await setup([payment, { ...payment, id: 'P2', taxAmount: null, tipAmount: 0, cashbackAmount: null }]);
    expect(await dayBook(MID, date)).toMatchObject({ ok: true, book: {
      payments: 2, grossCents: 2500, tipCents: 0, gstCents: 0, qstCents: 0, estimatedTax: false,
    } });
  });

  it.each([
    [{ ...payment, amount: maximum }, { ...payment, id: 'P2', amount: 1 }],
    [{ ...payment, amount: maximum, tipAmount: 1 }],
    [{ ...payment, amount: maximum, cashbackAmount: 1 }],
  ])('refuses an unsafe daily aggregate %# even when its inputs are safe integers', async (...payments) => {
    await setup(payments);
    expect(await dayBook(MID, date)).toMatchObject({ ok: false });
  });

  it('refuses an unsafe sum of separately valid refunds', async () => {
    await setup([], [
      { id: 'R1', amount: maximum, createdTime: start, payment: { id: 'P', tender: card } },
      { id: 'R2', amount: 1, createdTime: start, payment: { id: 'P', tender: card } },
    ]);
    expect(await dayBook(MID, date)).toMatchObject({ ok: false });
  });

  it('refuses a period whose individually valid days overflow its totals', async () => {
    await setup([{ ...payment, amount: maximum - 1 }]);
    expect(await rangeBooks(MID, date, '2026-11-02', 31)).toMatchObject({ ok: false });
  });

  it('refuses report JSON and both CSV exports rather than silently zeroing malformed tax', async () => {
    await setup([{ ...payment, taxAmount: 'invalid' }]);
    for (const response of [await report(request('')), await csv(request('/csv')), await entries(request('/journal'))]) {
      expect(response.ok).toBe(false);
      expect(response.headers.has('content-disposition')).toBe(false);
    }
  });
});

describe('exact CSV and tender names', () => {
  it('keeps arbitrary tender labels as literal keys, including inherited names', () => {
    const first = bookDay(date, ['__proto__', 'constructor', 'toString', 'carriage\rreturn'].map(label => ({
      ...payment, amount: 125, tender: { ...card, label },
    })));
    const second = bookDay('2026-11-02', []);
    expect(Object.keys(first.byTender)).toHaveLength(4);
    for (const label of ['__proto__', 'constructor', 'toString', 'carriage\rreturn']) {
      expect(first.byTender[label]).toBe(125);
    }
    const out = booksCsv([first, second]);
    expect(out).toContain('"tender:carriage\rreturn"');
    expect(out.split('\n')[2]).toMatch(/,0\.00,0\.00,0\.00,0\.00$/);
    expect(out).not.toContain('NaN');
  });

  it('exports exact positive and negative cents at the integer precision boundary', () => {
    const sale = bookDay(date, [{ ...payment, amount: maximum - 1 }]);
    const refund = bookDay('2026-11-02', [{ ...payment, amount: 0,
      refunds: { elements: [{ amount: maximum - 1 }] } }]);
    expect(booksCsv([sale, refund])).toContain('90071992547409.90');
    expect(booksCsv([sale, refund])).toContain('-90071992547409.90');
    expect(journalCsv(journal([sale, refund]), 'fr')).toContain('90071992547409.90');
    expect(booksCsv([sale, refund])).not.toContain('90071992547409.91');
    expect(journalCsv(journal([sale, refund]), 'fr')).not.toContain('90071992547409.91');
  });
});
