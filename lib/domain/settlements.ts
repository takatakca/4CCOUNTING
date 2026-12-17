import { createHash } from 'node:crypto';
import { cloverGet, mpath } from '../clover/api';
import { storeVerifiedSettlements } from './settlement-storage';
import { getStore } from '../core/store';

const COLLECTION = 'settlements';
const REQUIRED = ['settlement_id', 'settled_at', 'currency', 'gross_cents', 'fees_cents', 'refunds_cents', 'adjustments_cents', 'net_cents', 'payment_ids'] as const;

export interface SettlementInput {
  settlementId: string;
  settledAt: string;
  currency: 'CAD';
  grossCents: number;
  feesCents: number;
  refundsCents: number;
  adjustmentsCents: number;
  netCents: number;
  paymentIds: string[];
  rowSha256: string;
}

/**
 * Which Clover figure the statement matched. Processors deposit card sales WITH tips (and debit cash-back), while the
 * Clover payment `amount` excludes the tip: `settled` = amount + tip + cash-back, `sales` = amount only.
 */
export type MatchBasis = 'settled' | 'sales';

export interface SettlementRecord extends Omit<SettlementInput, 'rowSha256'> {
  rowSha256: string;
  sourceSha256: string;
  status: 'payments_matched';
  verifiedAt: string;
  /** Absent on records imported before 2026-12-07 (they matched on `sales`). */
  grossBasis?: MatchBasis;
  refundsBasis?: MatchBasis;
}

/** Clover lookups run a few at a time: fast for a daily batch of hundreds of payments, gentle on Clover's rate limit. */
const LOOKUPS_AT_ONCE = 4;
async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

const cents = (v: unknown): number => (v === undefined || v === null || v === '' ? 0 : Number(v));

type RefundIndex = Map<string, { paymentId: string; amount: unknown; tip: number; voided: boolean }>;

/** Compare only identified refunds. Equal amounts alone cannot establish that two refunds are the same. */
function distinctRefunds(raw: unknown, paymentId: string, seen: RefundIndex) {
  if (!Array.isArray(raw)) throw new Error(`Clover refunds for payment ${paymentId} have an unexpected shape.`);
  return raw.filter(refund => {
    if (!refund || typeof refund !== 'object' || Array.isArray(refund) ||
        (refund.voided != null && typeof refund.voided !== 'boolean') ||
        (refund.id !== undefined && (typeof refund.id !== 'string' || !refund.id.trim() || refund.id !== refund.id.trim()))) {
      throw new Error('Invalid Clover refund metadata.');
    }
    if (refund.payment?.id != null && refund.payment.id !== paymentId) {
      throw new Error('Clover refund references a different payment.');
    }

    const voided = refund.voided === true;
    if (refund.id === undefined) return !voided;
    const tip = cents(refund.tipAmount);
    const prior = seen.get(refund.id);
    if (prior) {
      if (prior.paymentId !== paymentId) throw new Error('Clover refund appears on multiple payments.');
      if (prior.amount !== refund.amount || prior.tip !== tip || prior.voided !== voided) {
        throw new Error('Conflicting Clover refund details.');
      }
      return false;
    }
    seen.set(refund.id, { paymentId, amount: refund.amount, tip, voided });
    return !voided;
  });
}

/** One Clover payment, read-only, with its refunds: the figures a settlement statement can be checked against. */
async function verifiedPayment(merchantId: string, paymentId: string, seenRefunds: RefundIndex): Promise<{ sales: number; settled: number; refundSales: number; refundSettled: number }> {
  const response = await cloverGet<any>(merchantId, mpath(merchantId, `/payments/${encodeURIComponent(paymentId)}`), { expand: 'refunds' });
  if (!response.ok || !response.json) throw new Error(`Clover payment ${paymentId} could not be verified: ${response.error ?? 'empty response'}`);
  const payment = response.json;
  if (String(payment.id ?? '') !== paymentId || payment.result !== 'SUCCESS' || !Number.isSafeInteger(payment.amount) || payment.amount < 0) {
    throw new Error(`Clover payment ${paymentId} is not a verified successful payment with an integer-cent amount.`);
  }
  const tip = cents(payment.tipAmount); const cashback = cents(payment.cashbackAmount);
  if (!Number.isSafeInteger(tip) || tip < 0 || !Number.isSafeInteger(cashback) || cashback < 0) throw new Error(`Clover payment ${paymentId} has an unreadable tip or cash-back amount.`);
  const refunds = distinctRefunds(payment.refunds?.elements ?? payment.refunds ?? [], paymentId, seenRefunds);
  let refundSales = 0; let refundSettled = 0;
  for (const refund of refunds) {
    if (refund?.voided === true) continue;
    const amount = refund?.amount; const refundTip = cents(refund?.tipAmount);
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(refundTip) || refundTip < 0) throw new Error(`Clover refund data for payment ${paymentId} is incomplete.`);
    refundSales += amount; refundSettled += amount + refundTip;
  }
  const sales = Number(payment.amount);
  return { sales, settled: sales + tip + cashback, refundSales, refundSettled };
}

function basisOf(statement: number, settled: number, sales: number): MatchBasis | null {
  if (statement === settled) return 'settled';
  if (statement === sales) return 'sales';
  return null;
}

function sha(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

type CsvRecord = { line: number; cells: string[] };

function parseCsv(text: string): CsvRecord[] {
  const rows: CsvRecord[] = [];
  let cells: string[] = [];
  let field = '';
  let line = 1;
  let start = line;
  let state: 'plain' | 'quoted' | 'closed' = 'plain';
  const finishRecord = () => {
    // Skip blank physical lines only. A row of delimiters is a malformed record.
    if (cells.length || field.trim() || state === 'closed') {
      cells.push(field);
      rows.push({ line: start, cells });
    }
    cells = [];
    field = '';
    state = 'plain';
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' || c === '\r') {
      const newline = c === '\r' && text[i + 1] === '\n' ? '\r\n' : c;
      i += newline.length - 1;
      line++;
      if (state === 'quoted') field += newline;
      else { finishRecord(); start = line; }
    } else if (state === 'quoted') {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') state = 'closed';
      else field += c;
    } else if (c === ',') {
      cells.push(field);
      field = '';
      state = 'plain';
    } else if (state === 'closed') {
      if (c !== ' ' && c !== '\t') throw new Error('CSV line ' + line + ': unexpected text after a closing quote.');
    } else if (c === '"') {
      if (field.length) throw new Error('CSV line ' + line + ': unexpected quote inside an unquoted field.');
      state = 'quoted';
    } else field += c;
  }
  if (state === 'quoted') throw new Error('CSV line ' + start + ': unterminated quoted field.');
  finishRecord();
  return rows;
}

function integer(value: string, field: string, line: number, signed = false): number {
  const s = value.trim();
  if (!(signed ? /^-?\d+$/.test(s) : /^\d+$/.test(s))) throw new Error(`CSV line ${line}: ${field} must be an integer number of cents.`);
  const n = Number(s);
  if (!Number.isSafeInteger(n)) throw new Error(`CSV line ${line}: ${field} is outside the safe integer range.`);
  return n;
}

/** Strict normalized CSV contract. Amounts are integer cents; no currency or zero defaults are inferred. */
export function parseSettlementCsv(input: string): SettlementInput[] {
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error('The settlement CSV is empty.');
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('The settlement CSV must contain a header and at least one settlement.');
  const headers = rows[0].cells.map((h) => h.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) throw new Error('The settlement CSV contains duplicate column names.');
  const missing = REQUIRED.filter((h) => !headers.includes(h));
  if (missing.length) throw new Error(`Missing required CSV columns: ${missing.join(', ')}.`);
  const index = Object.fromEntries(REQUIRED.map((h) => [h, headers.indexOf(h)])) as Record<typeof REQUIRED[number], number>;
  const ids = new Set<string>();
  const allPayments = new Set<string>();
  return rows.slice(1).map(({ cells, line }) => {
    if (cells.length !== headers.length) throw new Error(`CSV line ${line}: expected ${headers.length} columns, received ${cells.length}.`);
    const get = (key: typeof REQUIRED[number]) => (cells[index[key]] ?? '').trim();
    const settlementId = get('settlement_id');
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(settlementId)) throw new Error(`CSV line ${line}: invalid settlement_id.`);
    if (ids.has(settlementId)) throw new Error(`CSV line ${line}: duplicate settlement_id ${settlementId}.`);
    ids.add(settlementId);
    const settledAt = get('settled_at');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(settledAt) || Number.isNaN(Date.parse(settledAt)) || new Date(settledAt).toISOString().slice(0, 10) !== settledAt) throw new Error(`CSV line ${line}: settled_at must be YYYY-MM-DD.`);
    const currency = get('currency').toUpperCase();
    if (currency !== 'CAD') throw new Error(`CSV line ${line}: only CAD is accepted; received ${currency || '(blank)'}.`);
    const grossCents = integer(get('gross_cents'), 'gross_cents', line);
    const feesCents = integer(get('fees_cents'), 'fees_cents', line);
    const refundsCents = integer(get('refunds_cents'), 'refunds_cents', line);
    const adjustmentsCents = integer(get('adjustments_cents'), 'adjustments_cents', line, true);
    const netCents = integer(get('net_cents'), 'net_cents', line);
    if (grossCents - feesCents - refundsCents + adjustmentsCents !== netCents) throw new Error(`CSV line ${line}: gross - fees - refunds + adjustments must equal net.`);
    const paymentIds = get('payment_ids').split(';').map((v) => v.trim());
    if (paymentIds.some((v) => !/^[A-Za-z0-9._:-]{1,128}$/.test(v))) throw new Error(`CSV line ${line}: payment_ids must contain Clover payment IDs separated by semicolons.`);
    for (const paymentId of paymentIds) {
      if (allPayments.has(paymentId)) throw new Error(`CSV line ${line}: payment ${paymentId} appears more than once in this file.`);
      allPayments.add(paymentId);
    }
    const canonical = [settlementId, settledAt, currency, grossCents, feesCents, refundsCents, adjustmentsCents, netCents, [...paymentIds].sort().join(';')].join('|');
    return { settlementId, settledAt, currency: 'CAD', grossCents, feesCents, refundsCents, adjustmentsCents, netCents, paymentIds, rowSha256: sha(canonical) };
  });
}

/**
 * Match a normalized Clover settlement statement to the exact Clover payment IDs.
 * Only read-only Clover API calls are made. No payout, payment, or merchant data is written to Clover.
 */
export async function importSettlements(merchantId: string, csv: string): Promise<{ imported: number; unchanged: number; settlements: SettlementRecord[] }> {
  const rows = parseSettlementCsv(csv);
  const sourceSha256 = sha(csv);
  const store = getStore();
  const prepared: SettlementRecord[] = [];
  // Shared across newly verified payments in this file only, including concurrent batches.
  const seenRefunds: RefundIndex = new Map();

  for (const row of rows) {
    const settlementKey = `${merchantId}:${row.settlementId}`;
    const existing = await store.get<SettlementRecord>(COLLECTION, settlementKey);
    if (existing) {
      if (existing.merchantId !== merchantId || existing.data.rowSha256 !== row.rowSha256) {
        throw new Error(`Settlement ${row.settlementId} already exists with different source data; it was not overwritten.`);
      }
      prepared.push(existing.data);
      continue;
    }

    const found = await inBatches(row.paymentIds, LOOKUPS_AT_ONCE, (paymentId) => verifiedPayment(merchantId, paymentId, seenRefunds));
    const total = found.reduce((t, p) => ({ sales: t.sales + p.sales, settled: t.settled + p.settled, refundSales: t.refundSales + p.refundSales, refundSettled: t.refundSettled + p.refundSettled }), { sales: 0, settled: 0, refundSales: 0, refundSettled: 0 });
    if (!Object.values(total).every(Number.isSafeInteger)) throw new Error(`Clover totals for settlement ${row.settlementId} exceed the safe integer range.`);
    const grossBasis = basisOf(row.grossCents, total.settled, total.sales);
    if (!grossBasis) throw new Error(`Settlement ${row.settlementId}: statement gross does not match its Clover payments (statement ${row.grossCents}; Clover ${total.settled} with tips, ${total.sales} without).`);
    const refundsBasis = basisOf(row.refundsCents, total.refundSettled, total.refundSales);
    if (!refundsBasis) throw new Error(`Settlement ${row.settlementId}: statement refunds do not match its Clover payment refunds (statement ${row.refundsCents}; Clover ${total.refundSettled} with tips, ${total.refundSales} without).`);
    prepared.push({ ...row, sourceSha256, status: 'payments_matched', verifiedAt: new Date().toISOString(), grossBasis, refundsBasis });
  }

  const added = await storeVerifiedSettlements(merchantId, prepared);
  return { imported: added.length, unchanged: rows.length - added.length, settlements: added };
}

export async function recentSettlements(merchantId: string): Promise<SettlementRecord[]> {
  return (await getStore().list<SettlementRecord>(COLLECTION, { merchantId, limit: 100 })).map((d) => d.data);
}
