// Read-only Clover cash drawer events. These are displayed separately from sales and accounting entries.
import { mpath } from '../clover/api';
import { cloverConfig } from '../clover/config';
import { cloverFetch } from '../clover/http';
import { accessToken } from '../clover/oauth';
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
const PAGE_SIZE = 1000;
const DAY_MS = 86_400_000;
const USER_AGENT = '4CCOUNTING / 0.1.0 (Node.js; TAKATAK)';

function strictDate(value: string): boolean {
  // The shared localDayRange uses Date.UTC, which maps 00–99 to 1900–1999.
  if (!isDate(value) || value.startsWith('00')) return false;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function shortText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

async function cashEventPage(
  mid: string,
  filters: string[],
  offset: number,
  limit: number,
): Promise<{ ok: true; items: any[] } | { ok: false; error: string }> {
  const qs = new URLSearchParams();
  for (const filter of filters) qs.append('filter', filter);
  qs.append('expand', 'employee,device');
  qs.append('limit', String(limit));
  qs.append('offset', String(offset));
  const url = cloverConfig.apiBase + mpath(mid, '/cash_events') + '?' + qs.toString();

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken(mid, { force: attempt > 0 });
    if (!token) return { ok: false, error: 'This merchant is not connected (open the app from Clover once).' };
    let res: Response;
    try {
      res = await cloverFetch(url, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'User-Agent': USER_AGENT },
      });
    } catch {
      return { ok: false, error: 'Clover network error while reading cash events.' };
    }
    if (res.status === 401 && attempt === 0) {
      await res.body?.cancel().catch(() => undefined);
      continue;
    }
    // A 206 with a valid JSON envelope is still only a partial response.
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      return { ok: false, error: 'Clover HTTP ' + res.status + ' while reading cash events.' };
    }
    const json = await res.json().catch(() => null);
    if (!Array.isArray(json?.elements) || json.elements.length > limit) {
      return { ok: false, error: 'Clover returned an invalid cash event page.' };
    }
    return { ok: true, items: json.elements };
  }
  return { ok: false, error: 'Clover refused the token while reading cash events.' };
}

/**
 * Read Clover's cash event log for a Montréal calendar period.
 * Values remain signed integer cents: no sales, tax, cash-drawer or journal totals are inferred here.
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
  const filters = ['timestamp>=' + start, 'timestamp<' + end];
  const items: any[] = [];
  for (let offset = 0; offset < MAX_EVENTS; offset += PAGE_SIZE) {
    const page = await cashEventPage(mid, filters, offset, PAGE_SIZE);
    if (!page.ok) return page;
    items.push(...page.items);
    if (page.items.length < PAGE_SIZE) break;
  }

  // Detect a capped response instead of silently presenting the first 10,000 as complete.
  let truncated = false;
  if (items.length === MAX_EVENTS) {
    const probe = await cashEventPage(mid, filters, MAX_EVENTS, 1);
    if (!probe.ok) return { ok: false, error: 'Could not verify whether the Clover cash event list is complete.' };
    truncated = probe.items.length > 0;
  }

  const events: CashEvent[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Clover returned an incomplete or unsafe cash event. No partial report was shown.' };
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const type = typeof item.type === 'string' ? item.type.trim() : '';
    if (!id || id.length > 128 || !type || type.length > 40 ||
        !Number.isSafeInteger(item.amountChange) || !Number.isSafeInteger(item.timestamp)) {
      return { ok: false, error: 'Clover returned an incomplete or unsafe cash event. No partial report was shown.' };
    }
    if (item.timestamp < start || item.timestamp >= end) {
      return { ok: false, error: 'Clover returned an event outside the selected Montréal period. No partial report was shown.' };
    }
    if (seenIds.has(id)) {
      return { ok: false, error: 'Clover returned duplicate cash events. No partial report was shown.' };
    }
    seenIds.add(id);
    events.push({
      id,
      type,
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
