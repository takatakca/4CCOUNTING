// Finalisation 2026-12: tender classes, balanced journal entries, REW4RDS gift-card movements, anomalies, Loi 25 erasure.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookDay, tenderClass, REW4RDS_TENDER_KEY } from '@/lib/domain/books';
import { dayEntry, imbalance, journal, journalCsv } from '@/lib/domain/journal';
import { giftEverSeen, giftSummary, recordGiftEvent, GIFT_MOVEMENTS } from '@/lib/domain/giftcards';
import { findAnomalies } from '@/lib/domain/anomalies';
import { hooks } from '@/lib/domain';
import { getStore } from '@/lib/core/store';
import { signSession, sessionCookieName } from '@/lib/core/session';
import { MID, connect, fakeClover } from './helpers';
import { GET as journalRoute } from '@/app/api/reports/journal/route';
import { POST as eraseRoute } from '@/app/api/privacy/erase/route';

const tender = (labelKey: string, label = labelKey) => ({ labelKey, label });
const rates = { elements: [{ name: 'TPS', rate: 500000 }, { name: 'TVQ', rate: 997500 }] };
const day = [
  { result: 'SUCCESS', amount: 11498, taxAmount: 1498, tipAmount: 200, tender: tender('com.clover.tender.credit_card', 'Carte'), taxRates: rates, refunds: { elements: [] } },
  { result: 'SUCCESS', amount: 5749, taxAmount: 749, tipAmount: 0, cashbackAmount: 2000, tender: tender('com.clover.tender.debit_card', 'Débit'), taxRates: rates },
  { result: 'SUCCESS', amount: 2299, taxAmount: 299, tender: tender('com.clover.tender.cash', 'Comptant'), taxRates: rates, refunds: { elements: [{ amount: 1149 }] } },
  { result: 'SUCCESS', amount: 3000, taxAmount: 0, tender: tender(REW4RDS_TENDER_KEY, 'Carte-cadeau REW4RDS') },
  { result: 'SUCCESS', amount: 1000, taxAmount: 130, tender: tender('com.example.cheque', 'Chèque') },
  { result: 'FAIL', amount: 99999, tender: tender('com.clover.tender.cash') },
];

function asPerson(role: 'owner' | 'manager' | null, init: RequestInit & { url: string }): Request {
  const token = signSession({ merchantId: MID, employeeId: 'EMPLOYEE0001', role, name: 'Ana Tremblay' })!;
  return new Request(init.url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), cookie: `${sessionCookieName()}=${encodeURIComponent(token)}` } });
}

describe('tender classes and money received', () => {
  it('classifies Clover tenders and sums received = gross + tips − refunds, cash-back moved from cash to card', () => {
    expect(tenderClass({ tender: tender('com.clover.tender.cash') })).toBe('cash');
    expect(tenderClass({ tender: tender('com.unknown'), cardTransaction: { last4: '1234' } })).toBe('card');
    expect(tenderClass({ tender: tender(REW4RDS_TENDER_KEY) })).toBe('gift');
    expect(tenderClass({})).toBe('other');
    const b = bookDay('2026-12-01', day);
    expect(b.received).toEqual({ card: 11498 + 200 + 5749 + 2000, cash: 2299 - 1149 - 2000, gift: 3000, other: 1000 });
    const received = Object.values(b.received).reduce((s, v) => s + v, 0);
    expect(received).toBe(b.grossCents + b.tipCents - b.refundsCents);
  });
});

describe('VIP journal entries', () => {
  it('every day balances to the cent, negative sides move to the other column', () => {
    const b = bookDay('2026-12-01', day);
    const lines = dayEntry(b);
    expect(imbalance(lines)).toEqual({ '4CC-2026-12-01': 0 });
    const cash = lines.find((l) => l.account === 'CASH')!;
    expect(cash).toMatchObject({ debitCents: 0, creditCents: 850 }); // 2299 − 1149 − 2000 = −850
    expect(lines.find((l) => l.account === 'GST_PAYABLE')!.creditCents).toBe(b.gstCents);
    expect(lines.find((l) => l.account === 'TIPS_PAYABLE')!.creditCents).toBe(200);
  });

  it('a day of refunds only still balances; an empty day has no entry', () => {
    const refundsOnly = bookDay('2026-12-02', [{ result: 'SUCCESS', amount: 0, taxAmount: 0, tender: tender('com.clover.tender.credit_card'), refunds: { elements: [{ amount: 500 }] } }]);
    expect(Object.values(imbalance(dayEntry(refundsOnly)))).toEqual([0]);
    expect(dayEntry(bookDay('2026-12-03', []))).toEqual([]);
  });

  it('CSV has stable account keys and FR or EN names', () => {
    const csv = journalCsv(journal([bookDay('2026-12-01', day)]), 'en');
    expect(csv.split('\n')[0]).toBe('entry_id,date,account_key,account_name,description,debit,credit');
    expect(csv).toContain('4CC-2026-12-01,2026-12-01,CARD_RECEIVABLE,Card receivable (Clover)');
  });

  describe('route', () => {
    beforeEach(async () => {
      fakeClover([(url) => (url.pathname.endsWith('/payments') ? { elements: day.slice(0, 3) } : undefined)]);
      await connect();
    });
    afterEach(() => vi.unstubAllGlobals());

    it('serves a balanced CSV to a manager of a VIP merchant, and logs the export', async () => {
      const res = await journalRoute(asPerson('manager', { url: 'https://app.example.ca/api/reports/journal?from=2026-12-01&to=2026-12-01' }));
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/csv');
      expect(await res.text()).toContain('4CC-2026-12-01');
      const log = await getStore().list<any>('audit', { merchantId: MID });
      expect(log.some((d) => d.data.action === 'journal.export')).toBe(true);
    });
  });
});

describe('Premium REW4RDS gift-card movements', () => {
  beforeEach(() => { fakeClover(); });
  afterEach(() => vi.unstubAllGlobals());
  const ev = (id: string, type: string, data: any, source = 'rew4rd') => ({ id, type: 'app.event', createdAt: '2026-12-01T15:00:00.000Z', source, data: { type, data } });

  it('keeps issued / reloaded / redeemed amounts, never the cardholder reference, once per event', async () => {
    expect(await giftEverSeen(MID)).toBe(false);
    await hooks.onSuiteEvent!(ev('e1', 'rew4rd.card_issued', { merchantId: MID, amountCents: 5000, customerRef: 'cust-secret' }));
    await hooks.onSuiteEvent!(ev('e1', 'rew4rd.card_issued', { merchantId: MID, amountCents: 5000, customerRef: 'cust-secret' })); // repeat
    await recordGiftEvent(ev('e2', 'rew4rd.card_reloaded', { merchantId: MID, amountCents: 1000 }));
    await recordGiftEvent(ev('e3', 'rew4rd.card_redeemed', { merchantId: MID, amountCents: 2500 }));
    const s = await giftSummary(MID, '2026-12-01', '2026-12-01');
    expect(s).toMatchObject({ issuedCents: 5000, reloadedCents: 1000, redeemedCents: 2500, liabilityChangeCents: 3500, movements: 3 });
    const stored = await getStore().list<any>(GIFT_MOVEMENTS, { merchantId: MID });
    expect(JSON.stringify(stored)).not.toContain('cust-secret');
    expect(await giftEverSeen(MID)).toBe(true);
  });

  it('ignores other apps, unknown types, bad amounts and bad merchant IDs', async () => {
    expect(await recordGiftEvent(ev('x1', 'rew4rd.card_issued', { merchantId: MID, amountCents: 100 }, 'loy4lty'))).toBe(false);
    expect(await recordGiftEvent(ev('x2', 'rew4rd.card_voided', { merchantId: MID, amountCents: 100 }))).toBe(false);
    expect(await recordGiftEvent(ev('x3', 'rew4rd.card_issued', { merchantId: MID, amountCents: 10.5 }))).toBe(false);
    expect(await recordGiftEvent(ev('x4', 'rew4rd.card_issued', { merchantId: MID, amountCents: -1 }))).toBe(false);
    expect(await recordGiftEvent(ev('x5', 'rew4rd.card_issued', { merchantId: 'bad id', amountCents: 100 }))).toBe(false);
    expect(await getStore().list(GIFT_MOVEMENTS, {})).toEqual([]);
  });
});

describe('VIP anomalies', () => {
  it('flags estimated tax, high refunds, untaxed sales, unknown tenders, negative cash and gift-card gaps', () => {
    const b = bookDay('2026-12-01', day);
    const est = bookDay('2026-12-02', [{ result: 'SUCCESS', amount: 1150, taxAmount: 150, tender: tender('com.clover.tender.cash') }]);
    const untaxed = bookDay('2026-12-03', [{ result: 'SUCCESS', amount: 1000, taxAmount: 0, tender: tender('com.clover.tender.credit_card') }]);
    const refunds = bookDay('2026-12-05', [{ result: 'SUCCESS', amount: 1150, taxAmount: 150, taxRates: rates, tender: tender('com.clover.tender.credit_card'), refunds: { elements: [{ amount: 300 }] } }]);
    const kinds = findAnomalies([b, est, untaxed, refunds], { seen: true, summary: { issuedCents: 0, reloadedCents: 0, redeemedCents: 2500, liabilityChangeCents: -2500, movements: 1, first: null, last: null } }).map((a) => `${a.date}:${a.kind}`);
    expect(kinds).toEqual(expect.arrayContaining(['2026-12-05:high_refunds', '2026-12-01:estimated_tax', '2026-12-01:unknown_tender', '2026-12-01:negative_cash', '2026-12-02:estimated_tax', '2026-12-03:untaxed_sales', 'null:gift_mismatch']));
    expect(findAnomalies([bookDay('2026-12-04', [])])).toEqual([]);
  });
});

describe('Loi 25 — erasure', () => {
  beforeEach(async () => { fakeClover(); await connect(); });
  afterEach(() => vi.unstubAllGlobals());
  const form = (confirm: string) => { const f = new FormData(); f.set('confirm', confirm); return f; };

  it('requires a confirmed owner even if the merchant delegates the action', async () => {
    await getStore().setKv(`m:${MID}:access`, { min: { 'privacy.erase': 'manager' }, unverified: 'owner' });
    for (const role of [null, 'manager'] as const) {
      const req = asPerson(role, { url: 'https://app.example.ca/api/privacy/erase', method: 'POST', body: form(MID) });
      expect((await eraseRoute(req)).status).toBe(403);
    }
    expect(await getStore().merchantCounts(MID)).toHaveProperty('_merchants');
  });

  it('refuses a manager, refuses a wrong confirmation, then records one owner request and preserves financial records pending review', async () => {
    await recordGiftEvent({ id: 'g1', type: 'app.event', createdAt: new Date().toISOString(), source: 'rew4rd', data: { type: 'rew4rd.card_issued', data: { merchantId: MID, amountCents: 100 } } });
    const url = 'https://app.example.ca/api/privacy/erase';
    expect((await eraseRoute(asPerson('manager', { url, method: 'POST', body: form(MID) }))).status).toBe(403);
    const wrong = await eraseRoute(asPerson('owner', { url, method: 'POST', body: form('NOPE'), headers: { accept: 'text/html' } }));
    expect(wrong.status).toBe(303);
    expect(wrong.headers.get('location')).toBe('/app/privacy?error=confirm');
    expect(Object.keys(await getStore().merchantCounts(MID)).length).toBeGreaterThan(0);
    const done = await eraseRoute(asPerson('owner', { url, method: 'POST', body: form(MID), headers: { accept: 'text/html' } }));
    expect(done.headers.get('location')).toBe('/app/privacy');
    const key = `m:${MID}:privacy:erasure-request`;
    const receipt = await getStore().getKv(key);
    expect(receipt).toMatchObject({ status: 'pending_review' });
    const repeat = await eraseRoute(asPerson('owner', { url, method: 'POST', body: form(MID) }));
    expect(repeat.status).toBe(202);
    expect(await getStore().getKv(key)).toEqual(receipt);
    expect(await getStore().merchantCounts(MID)).toHaveProperty('gift_movements', 1);
  });
});
