import { eventTime, orderCents, updateMovement } from './suite-ledger';
// 4CCOUNTING — the merchant's books from Clover payments, Québec taxes split.
//  - Each day (Montréal time): payments, gross, GST (TPS 5 %), QST (TVQ 9.975 %), other taxes, tips, refunds,
//    net sales, by tender. A payment's tax is split by its own tax rates (Clover PaymentTaxRate list) in proportion of
//    their rates; a payment without that list is split 5 : 9.975 and marked "estimated".
//  - Platform sales (Uber Eats, DoorDash, Skip…) arrive from Food Hub (TAKATAK Suite) and are shown apart: the
//    platforms collect and pay them, they are not Clover payments.
//  - CSV for the accountant. Base: up to 31 days per report; VIP: up to 400 days.
//  - Not a sales-recording system (SRS/MEV): Revenu Québec receipts are TAKATAK MEV's job (QCMEV.CA).
import { cloverGet, mpath } from '../clover/api';
import { getStore } from '../core/store';
import { isDate, localDate, localDayRange } from '../core/time';
import { decimalCents, optionalCents, requireCents, roundRatio, sumCents } from './report-cents';

export interface DayBook {
  date: string; payments: number; grossCents: number; netSalesCents: number; gstCents: number; qstCents: number; otherTaxCents: number; tipCents: number; refundsCents: number;
  estimatedTax: boolean; byTender: Record<string, number>;
  /** Money received per tender class: amount + tip − refunds (debit cash-back moves from cash to card). Sum = gross + tips − refunds. */
  received: Record<TenderClass, number>;
}

/** card: Clover credit/debit · cash · gift: the REW4RDS gift-card tender · other: any other or custom tender. */
export type TenderClass = 'card' | 'cash' | 'gift' | 'other';
export const TENDER_CLASSES: TenderClass[] = ['card', 'cash', 'gift', 'other'];
/** The custom tender REW4RDS creates in the merchant's Clover (takatakca/REW4RD lib/domain/giftcards.ts TENDER_KEY). */
export const REW4RDS_TENDER_KEY = 'com.takatak.rew4rds.giftcard';

export function tenderClass(p: any): TenderClass {
  const key = String(p?.tender?.labelKey ?? '');
  if (key === 'com.clover.tender.cash') return 'cash';
  if (key === REW4RDS_TENDER_KEY) return 'gift';
  if (key === 'com.clover.tender.credit_card' || key === 'com.clover.tender.debit_card' || p?.cardTransaction) return 'card';
  return 'other';
}

const isGst = (name: string) => /\b(tps|gst|hst)\b/i.test(name) || /f[ée]d[ée]ral/i.test(name);
const isQst = (name: string) => /\b(tvq|qst)\b/i.test(name) || /qu[ée]bec/i.test(name);

/** Split one payment's tax by its own rates; keep the established rounding/bucket policy. */
export function splitTax(taxCents: number, rates: unknown): { gst: number; qst: number; other: number; estimated: boolean } {
  requireCents(taxCents);
  if (rates != null && !Array.isArray(rates)) throw new RangeError('Invalid Clover tax rates.');
  const list: Array<{ name: string; rate: bigint }> = [];
  for (const r of rates ?? []) {
    if (r == null || typeof r !== 'object' || !Number.isSafeInteger(r.rate) || r.rate < 0 ||
        (r.name != null && typeof r.name !== 'string')) throw new RangeError('Invalid Clover tax rate.');
    if (r.rate > 0) list.push({ name: r.name ?? '', rate: BigInt(r.rate) });
  }
  if (!taxCents) return { gst: 0, qst: 0, other: 0, estimated: false };
  // 5 : 9.975 = 200 : 399, preserving the existing estimated split without float error.
  if (!list.length) {
    const gst = roundRatio(BigInt(taxCents) * 200n, 599n);
    return { gst, qst: sumCents(taxCents, -gst), other: 0, estimated: true };
  }
  const total = list.reduce((s, r) => s + r.rate, 0n);
  let gst = 0; let qst = 0; let other = 0;
  for (const r of list) {
    const part = roundRatio(BigInt(taxCents) * r.rate, total);
    if (isGst(r.name)) gst = sumCents(gst, part);
    else if (isQst(r.name)) qst = sumCents(qst, part);
    else other = sumCents(other, part);
  }
  const diff = sumCents(taxCents, -gst, -qst, -other); // rounding stays in the largest bucket
  if (qst >= gst && qst >= other) qst = sumCents(qst, diff);
  else if (gst >= other) gst = sumCents(gst, diff);
  else other = sumCents(other, diff);
  return { gst, qst, other, estimated: false };
}

export function bookDay(date: string, payments: any[], start = -Infinity, end = Infinity): DayBook {
  const b: DayBook = { date, payments: 0, grossCents: 0, netSalesCents: 0, gstCents: 0, qstCents: 0, otherTaxCents: 0, tipCents: 0, refundsCents: 0, estimatedTax: false, byTender: Object.create(null), received: { card: 0, cash: 0, gift: 0, other: 0 } };
  let tax = 0;
  for (const p of payments) {
    if (p.result && p.result !== 'SUCCESS') continue;
    const amount = requireCents(p.amount);
    const t = optionalCents(p.taxAmount);
    const tip = optionalCents(p.tipAmount);
    const suppliedCashback = optionalCents(p.cashbackAmount);
    const rates = p.taxRates == null || Array.isArray(p.taxRates) ? p.taxRates : p.taxRates.elements;
    if (p.taxRates != null && !Array.isArray(rates)) throw new RangeError('Invalid Clover tax rate expansion.');
    const s = splitTax(t, rates);
    b.payments++;
    b.grossCents = sumCents(b.grossCents, amount);
    b.tipCents = sumCents(b.tipCents, tip);
    tax = sumCents(tax, t);
    b.gstCents = sumCents(b.gstCents, s.gst);
    b.qstCents = sumCents(b.qstCents, s.qst);
    b.otherTaxCents = sumCents(b.otherTaxCents, s.other);
    b.estimatedTax ||= s.estimated;
    const label = String(p.tender?.label ?? 'Autre');
    b.byTender[label] = sumCents(b.byTender[label] ?? 0, amount);
    let refunded = 0;
    for (const r of (p.refunds?.elements ?? [])) {
      const at = Number(r.createdTime);
      if (r.voided || (Number.isFinite(at) && (at < start || at >= end))) continue;
      refunded = sumCents(refunded, requireCents(r.amount));
    }
    b.refundsCents = sumCents(b.refundsCents, refunded);
    const cls = tenderClass(p);
    const cashback = cls === 'card' ? suppliedCashback : 0;
    b.received[cls] = sumCents(b.received[cls], amount, tip, cashback, -refunded);
    b.received.cash = sumCents(b.received.cash, -cashback); // debit cash-back: charged on the card, handed out from the drawer
  }
  b.netSalesCents = sumCents(b.grossCents, -tax, -b.refundsCents);
  return b;
}

// A partial page set must never be presented as a complete accounting report.
async function readDay(mid: string, resource: 'payments' | 'refunds', start: number, end: number) {
  const items: any[] = [];
  const expand = resource === 'payments' ? 'tender,taxRates' : 'payment,overrideMerchantTender';
  for (let offset = 0; ; offset += 1000) {
    const result = await cloverGet(mid, mpath(mid, '/' + resource), {
      filter: [`createdTime>=${start}`, `createdTime<${end}`], expand, limit: 1000, offset,
    });
    const page = result.json?.elements;
    if (!result.ok || !Array.isArray(page) || page.length > 1000 || items.length + page.length > 10_000) {
      return { ok: false as const, error: `Could not read a complete day of Clover ${resource}.` };
    }
    items.push(...page);
    if (page.length < 1000) return { ok: true as const, items };
  }
}

const calendarDate = (date: string) => isDate(date) && date >= '0100-01-01' && new Date(date).toISOString().slice(0, 10) === date;

export async function dayBook(mid: string, date: string): Promise<{ ok: true; book: DayBook } | { ok: false; error: string }> {
  if (!calendarDate(date)) return { ok: false, error: 'Invalid calendar date.' };
  const [start, end] = localDayRange(date);
  const payments = await readDay(mid, 'payments', start, end);
  if (!payments.ok) return payments;
  const tenders = new Map<string, TenderClass>();
  for (const p of payments.items) {
    if (p?.result && p.result !== 'SUCCESS') continue;
    if (!Number.isSafeInteger(p?.amount) || (p.id && tenders.has(p.id))) return { ok: false, error: 'Incomplete or duplicate Clover payment.' };
    if (p.id) tenders.set(p.id, tenderClass(p));
  }
  // A refund belongs to its own local day, even when the sale predates the report.
  // Never count the payment expansion a second time.
  const refunds = await readDay(mid, 'refunds', start, end);
  if (!refunds.ok) return refunds;
  let book: DayBook;
  try { book = bookDay(date, payments.items.map(p => ({ ...p, refunds: undefined }))); }
  catch { return { ok: false, error: 'Invalid or unsafe Clover payment amounts or tax rates.' }; }
  const seen = new Map<string, string>();
  for (const r of refunds.items) {
    if (typeof r?.id !== 'string' || !r.id.trim() || !Number.isSafeInteger(r.createdTime) || r.createdTime < 0 ||
        !Number.isSafeInteger(r.amount) || r.amount < 0 || (r.voided != null && typeof r.voided !== 'boolean')) {
      return { ok: false, error: 'Incomplete Clover refund.' };
    }
    if (r.createdTime < start || r.createdTime >= end) continue;
    const tender = r.overrideMerchantTender ? tenderClass({ tender: r.overrideMerchantTender })
      : tenders.get(r.payment?.id) ?? tenderClass(r.payment);
    const signature = JSON.stringify([r.createdTime, r.amount, !!r.voided, r.payment?.id, tender]);
    if (seen.has(r.id)) {
      if (seen.get(r.id) !== signature) return { ok: false, error: 'Conflicting Clover refund records.' };
      continue;
    }
    seen.set(r.id, signature);
    if (r.voided) continue;
    try {
      book.received[tender] = sumCents(book.received[tender], -r.amount);
      book.refundsCents = sumCents(book.refundsCents, r.amount);
      book.netSalesCents = sumCents(book.netSalesCents, -r.amount);
    } catch { return { ok: false, error: 'Unsafe Clover refund totals.' }; }
  }
  return { ok: true, book };
}

function datesBetween(from: string, to: string, maxDays: number): string[] {
  const start = Date.parse(from);
  const count = 1 + (Date.parse(to) - start) / 86_400_000;
  if (count > maxDays) return [];
  return Array.from({ length: count }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

export async function rangeBooks(mid: string, from: string, to: string, maxDays: number): Promise<{ ok: true; days: DayBook[] } | { ok: false; error: string }> {
  if (!calendarDate(from) || !calendarDate(to)) return { ok: false, error: 'Invalid calendar date.' };
  if (from > to) return { ok: false, error: '"from" must be on or before "to".' };
  const dates = datesBetween(from, to, maxDays);
  if (!dates.length) return { ok: false, error: `At most ${maxDays} days per report on this plan.` };
  if (to > localDate()) return { ok: false, error: 'The report cannot go past today.' };
  const days: DayBook[] = [];
  const fields = ['payments', 'grossCents', 'netSalesCents', 'gstCents', 'qstCents', 'otherTaxCents', 'tipCents', 'refundsCents'] as const;
  const totals = new Map<string, number>();
  const received = new Map<string, number>();
  const byTender = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, cents: number) => map.set(key, sumCents(map.get(key) ?? 0, cents));
  for (const d of dates) {
    const r = await dayBook(mid, d);
    if (!r.ok) return r;
    try {
      for (const key of fields) add(totals, key, r.book[key]);
      for (const [key, cents] of Object.entries(r.book.received)) add(received, key, cents);
      for (const [key, cents] of Object.entries(r.book.byTender)) add(byTender, key, cents);
    } catch { return { ok: false, error: 'Unsafe Clover period totals.' }; }
    days.push(r.book);
  }
  return { ok: true, days };
}

const cad = decimalCents;
export function booksCsv(days: DayBook[]): string {
  const tenders = [...new Set(days.flatMap((d) => Object.keys(d.byTender)))].sort();
  const head = ['date', 'payments', 'gross', 'net_sales', 'gst_tps', 'qst_tvq', 'other_tax', 'tips', 'refunds', 'tax_estimated', ...tenders.map((t) => `tender:${t}`)];
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = days.map((d) => [d.date, String(d.payments), cad(d.grossCents), cad(d.netSalesCents), cad(d.gstCents), cad(d.qstCents), cad(d.otherTaxCents), cad(d.tipCents), cad(d.refundsCents), d.estimatedTax ? 'yes' : 'no', ...tenders.map((t) => cad(Object.hasOwn(d.byTender, t) ? d.byTender[t] : 0))]);
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

// ---- platform sales from Food Hub ----
import { periodTotals } from './period-totals';

export const PLATFORM = 'platform_orders';
export interface PlatformOrder { orderId: string; channel: string; status: string; totalCents: number; taxCents: number; tipCents: number; placedAt: string; eventAt?: string }

export async function recordPlatformOrder(order: any, event?: { createdAt: string; type: string }): Promise<boolean> {
  const mid = order?.cloverMerchantId;
  const ref = order?.orderId;
  if (typeof mid !== 'string' || !/^[A-Z0-9]{6,20}$/.test(mid) ||
      !(typeof ref === 'string' && ref.trim() && ref === ref.trim() || Number.isSafeInteger(ref))) return false;
  const orderId = String(ref);
  const eventAt = eventTime(event?.createdAt);
  if (event?.createdAt && !eventAt) return false;
  return updateMovement<PlatformOrder>(PLATFORM, mid, orderId, previous => {
    // Creation is a one-time snapshot. Only a status event can revise an existing order.
    if (previous && event?.type === 'order.created') return true;
    if (previous?.eventAt) {
      if (!eventAt) return false;
      if (eventAt < previous.eventAt) return true;
    }
    // Status notifications may carry only the changed fields. Never book them on the server clock.
    const placedAt = eventTime(order.placedAt === undefined ? previous?.placedAt : order.placedAt);
    const totalCents = order.total === undefined ? previous?.totalCents : orderCents(order.total);
    const taxCents = order.tax === undefined ? previous?.taxCents ?? 0 : orderCents(order.tax);
    const tipCents = order.tip === undefined ? previous?.tipCents ?? 0 : orderCents(order.tip);
    const channel = order.channel === undefined ? previous?.channel ?? 'other' : order.channel;
    const status = order.status === undefined ? previous?.status ?? '' : order.status;
    if (!placedAt || totalCents == null || taxCents == null || tipCents == null ||
        ![totalCents, taxCents, tipCents].every(Number.isSafeInteger) ||
        typeof channel !== 'string' || !channel.trim() || typeof status !== 'string' ||
        (event?.type === 'order.status_changed' && !status.trim())) return false;
    const data: PlatformOrder = { orderId, channel, status, totalCents, taxCents, tipCents, placedAt };
    if (eventAt) data.eventAt = eventAt;
    return { data, at: placedAt };
  });
}

export async function platformTotals(mid: string, from: string, to: string): Promise<Array<{ channel: string; orders: number; totalCents: number }>> {
  const groups = await periodTotals(PLATFORM, mid, from, to);
  return groups.map(({ key, count, cents }) => ({ channel: key, orders: count, totalCents: cents }))
    .sort((a, b) => b.totalCents - a.totalCents);
}
