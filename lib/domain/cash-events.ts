// Read-only Clover cash drawer events. These are displayed separately from sales and accounting entries.
import { cloverGet, cloverGetAll, mpath } from '../clover/api';
import { isDate, localDate, localDayRange } from '../core/time';

export interface CashEvent {
  id: string;
  type: string;
  amountChange: number;
  timestamp: number;
  note: string | null;
  employeeName: string | null;
  deviceName: string | null;
}

export type CashEventsResult =
  | { ok: true; events: CashEvent[]; truncated: boolean }
  | { ok: false; error: string };

const MAX_EVENTS = 10_000;
const DAY_MS = 86_400_000;

function strictDate(value: string): boolean {
  if (!isDate(value)) return false;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function shortText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

/**
 * Read Clover's cash event log for a Montréal calendar period.
 * Values remain raw, signed cents: no sales, tax, cash-drawer or journal totals are inferred here.
 */
export async function rangeCashEvents(mid: string, from: string, to: string, maxDays: number): Promise<CashEventsResult> {
  if (!strictDate(from) || !strictDate(to) || from > to) {
    return { ok: false, error: 'Choose a valid date range (YYYY-MM-DD), with the start on or before the end.' };
  }
  const dayCount = Math.floor((Date.parse(to + 'T12:00:00.000Z') - Date.parse(from + 'T12:00:00.000Z')) / DAY_MS) + 1;
  if (dayCount > maxDays) return { ok: false, error: 'At most ' + maxDays + ' days per report on this plan.' };
  if (to > localDate()) return { ok: false, error: 'The report cannot go past today.' };

  const start = localDayRange(from)[0];
  const end = localDayRange(to)[1];
  const path = mpath(mid, '/cash_events');
  const query = { filter: ['timestamp>=' + start, 'timestamp<' + end], expand: 'employee,device' };
  const r = await cloverGetAll<any>(mid, path, query, MAX_EVENTS);
  if (!r.ok) return { ok: false, error: r.error ?? 'Could not read Clover cash events.' };

  // Detect a capped response instead of silently presenting the first 10,000 as complete.
  let truncated = false;
  if (r.items.length === MAX_EVENTS) {
    const probe = await cloverGet<{ elements?: unknown[] }>(mid, path, { ...query, limit: 1, offset: MAX_EVENTS });
    if (!probe.ok) return { ok: false, error: probe.error ?? 'Could not verify whether the Clover cash event list is complete.' };
    truncated = Array.isArray(probe.json?.elements) && probe.json.elements.length > 0;
  }

  const events: CashEvent[] = [];
  for (let i = 0; i < r.items.length; i++) {
    const item = r.items[i];
    if (!item || typeof item.type !== 'string' || !Number.isSafeInteger(item.amountChange) || !Number.isSafeInteger(item.timestamp)) {
      return { ok: false, error: 'Clover returned an incomplete or unsafe cash event. No partial report was shown.' };
    }
    events.push({
      id: shortText(item.id, 128) ?? String(item.timestamp) + ':' + i,
      type: item.type.slice(0, 40),
      amountChange: item.amountChange,
      timestamp: item.timestamp,
      note: shortText(item.note, 200),
      employeeName: shortText(item.employee?.name, 100),
      deviceName: shortText(item.device?.name, 100),
    });
  }
  events.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
  return { ok: true, events, truncated };
}
