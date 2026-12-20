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

describe('Cash event page integrity', () => {
  const date = '2026-10-27';
  const row = (i: number) => ({
    id: 'cash-' + i, type: 'LOAD', amountChange: i,
    timestamp: Date.parse('2026-10-27T17:00:00Z') + i,
  });
  const report = () => rangeCashEvents(MID, date, date, 31);

  it('refuses a partial HTTP response even when the body looks complete', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ elements: [row(0)] }, { status: 206 }));
    expect(await report()).toMatchObject({ ok: false });
  });

  it('rejects any page larger than the requested limit', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ elements: Array.from({ length: 1001 }, (_, i) => row(i)) }));
    expect(await report()).toMatchObject({ ok: false });
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/cash_events'))).toHaveLength(1);
  });

  it('returns a controlled error when the second page stream is interrupted', async () => {
    const broken = new Response(new ReadableStream({ start(c) { c.error(new Error('interrupted')); } }));
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ elements: Array.from({ length: 1000 }, (_, i) => row(i)) }))
      .mockResolvedValueOnce(broken);
    const result = await report();
    expect(result).toMatchObject({ ok: false });
    expect(result).not.toHaveProperty('events');
  });

  it.each([10000, 10001])('distinguishes a complete list from a capped list (%i rows)', async count => {
    events = Array.from({ length: count }, (_, i) => row(i));
    const result = await report();
    if (!result.ok) throw new Error(result.error);
    expect(result.events).toHaveLength(10000);
    expect(result.truncated).toBe(count > 10000);
    const pages = calls.filter(c => c.path.endsWith('/cash_events'));
    expect(pages).toHaveLength(11);
    expect(pages[10].search).toContain('limit=1&offset=10000');
  });

  it('rejects years Date.UTC would silently map into the 1900s', async () => {
    expect(await rangeCashEvents(MID, '0099-01-01', '0099-01-01', 31)).toMatchObject({ ok: false });
    expect(calls.some(c => c.path.endsWith('/cash_events'))).toBe(false);
  });

  it.each([
    ['2025-03-09', '2025-03-09T05:00:00Z', '2025-03-10T04:00:00Z'],
    ['2025-11-02', '2025-11-02T04:00:00Z', '2025-11-03T05:00:00Z'],
  ])('uses exact Montréal boundaries on %s', async (day, start, end) => {
    events = [{ ...row(0), timestamp: Date.parse(start) }, { ...row(1), timestamp: Date.parse(end) - 1 }];
    expect(await rangeCashEvents(MID, day, day, 1)).toMatchObject({ ok: true, events });
    events = [{ ...row(2), timestamp: Date.parse(end) }];
    expect(await rangeCashEvents(MID, day, day, 1)).toMatchObject({ ok: false });
  });
});

describe('Cash events screen', () => {
  async function screen(from: string, to: string) {
    const { Panel } = await import('@/components/Panel');
    const { renderToReadableStream } = await import('react-dom/server');
    const ctx = { lang: 'fr', tier: 'premium', merchantId: MID, merchant: null, policy: null,
      session: null, role: 'manager', person: null, roleVerified: true, can: () => true } as const;
    const panel = await Panel({ ctx, section: 'cash-events', query: { from, to } });
    return new Response(await renderToReadableStream(panel)).text();
  }

  it.each(['2026-10-28', 'bad-date'])('does not silently substitute a different date range (%s)', async from => {
    const html = await screen(from, '2026-10-27');
    expect(calls.some(c => c.path.endsWith('/cash_events'))).toBe(false);
    expect(html).toContain('Vérifiez la période');
  });

  it('displays exact cents for large adjustments', async () => {
    events = [{ id: 'large', type: 'ADJUSTMENT', timestamp: Date.parse('2026-10-27T17:00:00Z'),
      amountChange: -Number.MAX_SAFE_INTEGER }];
    const html = await screen('2026-10-27', '2026-10-27');
    expect(html.replace(/\s/g, '').includes('-90071992547409,91')).toBe(true);
  });

  it('warns above a capped list', { timeout: 20000 }, async () => {
    events = Array.from({ length: 10001 }, (_, i) => ({
      id: 'evt-' + i, type: 'ADJUSTMENT', timestamp: Date.parse('2026-10-27T17:00:00Z') + i,
      amountChange: 1,
    }));
    const html = await screen('2026-10-27', '2026-10-27');
    expect(html.indexOf('Plus de 10 000')).toBeGreaterThan(-1);
    expect(html.indexOf('Plus de 10 000')).toBeLessThan(html.indexOf('<table'));
  });
});
