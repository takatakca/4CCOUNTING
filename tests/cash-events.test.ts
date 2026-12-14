// Read-only Clover cash event report: filters, pagination, normalization and fail-closed behavior.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rangeCashEvents } from '@/lib/domain/cash-events';
import { connect, fakeClover, MID } from './helpers';

let events: any[] = [];
let calls: ReturnType<typeof fakeClover>;

beforeEach(async () => {
  events = [];
  calls = fakeClover([(url) => {
    if (!url.pathname.endsWith('/cash_events')) return undefined;
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 1000);
    return { elements: events.slice(offset, offset + limit) };
  }]);
  await connect();
});

afterEach(() => vi.unstubAllGlobals());

describe('Clover cash events', () => {
  it('reads and normalizes the selected Montréal period without exposing expanded records', async () => {
    events = [
      { id: 'later', type: 'LOAD', amountChange: 1500, timestamp: Date.parse('2026-10-27T19:00:00Z'), note: 'Cash drawer', employee: { id: 'e1', name: 'Sam', email: 'private@example.test' }, device: { id: 'd1', name: 'Front POS' }, merchant: { id: MID } },
      { id: 'earlier', type: 'UNLOAD', amountChange: -500, timestamp: Date.parse('2026-10-27T17:00:00Z'), note: null, employee: { name: 'Alex' }, device: { name: 'Back POS' } },
    ];
    const r = await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31);
    expect(r).toMatchObject({ ok: true, truncated: false });
    if (!r.ok) throw new Error(r.error);
    expect(r.events).toEqual([
      { id: 'earlier', type: 'UNLOAD', amountChange: -500, timestamp: Date.parse('2026-10-27T17:00:00Z'), note: null, employeeName: 'Alex', deviceName: 'Back POS' },
      { id: 'later', type: 'LOAD', amountChange: 1500, timestamp: Date.parse('2026-10-27T19:00:00Z'), note: 'Cash drawer', employeeName: 'Sam', deviceName: 'Front POS' },
    ]);
    const requests = calls.filter((c) => c.path.endsWith('/cash_events'));
    expect(requests).toHaveLength(1);
    expect(requests[0].search).toContain('expand=employee%2Cdevice');
    expect(requests[0].search).toContain('filter=timestamp%3E%3D');
    expect(requests[0].search).toContain('filter=timestamp%3C');
    const fetchCall = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('/cash_events'));
    expect((fetchCall?.[1]?.headers as Record<string, string>)?.['User-Agent']).toBe('4CCOUNTING / 0.1.0 (Node.js; TAKATAK)');
    expect(JSON.stringify(r)).not.toContain('private@example.test');
  });

  it('paginates instead of silently stopping at Clover’s 1,000-row page size', async () => {
    events = Array.from({ length: 1001 }, (_, i) => ({
      id: 'event-' + i, type: 'ADJUSTMENT', amountChange: i - 500,
      timestamp: Date.parse('2026-10-27T17:00:00Z') + i,
    }));
    const r = await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.error);
    expect(r.events).toHaveLength(1001);
    expect(calls.filter((c) => c.path.endsWith('/cash_events'))).toHaveLength(2);
  });

  it('refuses an unsafe event instead of showing a partial financial record', async () => {
    events = [{ id: 'bad', type: 'LOAD', amountChange: 1.25, timestamp: Date.parse('2026-10-27T17:00:00Z') }];
    expect(await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31)).toMatchObject({ ok: false });
  });

  it('rejects an event outside the requested Montréal day even if Clover returns it', async () => {
    events = [{ id: 'outside', type: 'LOAD', amountChange: 100, timestamp: Date.parse('2026-10-27T03:59:59Z') }];
    const r = await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31);
    expect(r).toMatchObject({ ok: false, error: 'Clover returned an event outside the selected Montréal period. No partial report was shown.' });
  });

  it('rejects duplicate event IDs across pages rather than showing duplicate movements', async () => {
    events = Array.from({ length: 1001 }, (_, i) => ({
      id: 'event-' + i, type: 'ADJUSTMENT', amountChange: i - 500,
      timestamp: Date.parse('2026-10-27T17:00:00Z') + i,
    }));
    events[1000].id = 'event-0';
    const r = await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31);
    expect(r).toMatchObject({ ok: false, error: 'Clover returned duplicate cash events. No partial report was shown.' });
    expect(calls.filter((c) => c.path.endsWith('/cash_events'))).toHaveLength(2);
  });

  it('rejects missing, blank and oversized Clover event IDs instead of fabricating identifiers', async () => {
    const timestamp = Date.parse('2026-10-27T17:00:00Z');
    const invalid = [
      { type: 'LOAD', amountChange: 100, timestamp },
      { id: '   ', type: 'LOAD', amountChange: 100, timestamp },
      { id: 'x'.repeat(129), type: 'LOAD', amountChange: 100, timestamp },
    ];
    for (const event of invalid) {
      events = [event];
      expect(await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31)).toMatchObject({
        ok: false,
        error: 'Clover returned an incomplete or unsafe cash event. No partial report was shown.',
      });
    }
  });

  it('rejects blank and oversized event types instead of silently truncating them', async () => {
    const timestamp = Date.parse('2026-10-27T17:00:00Z');
    for (const type of ['   ', 'X'.repeat(41)]) {
      events = [{ id: 'event-valid', type, amountChange: 100, timestamp }];
      expect(await rangeCashEvents(MID, '2026-10-27', '2026-10-27', 31)).toMatchObject({
        ok: false,
        error: 'Clover returned an incomplete or unsafe cash event. No partial report was shown.',
      });
    }
  });

  it('rejects invalid, reversed, overlong and future periods before calling Clover', async () => {
    expect(await rangeCashEvents(MID, '2026-10-27', '2026-10-26', 31)).toMatchObject({ ok: false });
    expect(await rangeCashEvents(MID, '2026-10-01', '2026-11-01', 31)).toMatchObject({ ok: false });
    expect(await rangeCashEvents(MID, '9999-12-31', '9999-12-31', 31)).toMatchObject({ ok: false });
    expect(calls.filter((c) => c.path.endsWith('/cash_events'))).toHaveLength(0);
  });
});
