import { POST } from '@/app/api/reconciliation/settlements/route';
import { sessionCookieName, signSession } from '@/lib/core/session';
import { afterEach, expect, it, vi } from 'vitest';
import { importSettlements, parseSettlementCsv, recentSettlements } from '@/lib/domain/settlements';
import { getStore } from '@/lib/core/store';
import { connect, fakeClover, MID } from './helpers';

const header = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids';
const valid = 'a,2026-12-01,CAD,1200,100,0,0,1100,P1';
const csv = (...rows: string[]) => [header, ...rows].join('\r\n');
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['gross', valid.replace('1200', '"12"00')],
  ['net', valid.replace('1100', '"11"00')],
  ['payment', valid.replace('P1', '"P"1')],
  ['settlement', valid.replace('a,', '"a"2,')],
  ['embedded quote', valid + ',ab"cd'],
])('rejects a broken quoted field (%s)', (name, row) => {
  const text = name === 'embedded quote' ? header + ',memo\n' + row : csv(row);
  expect(() => parseSettlementCsv(text)).toThrow(/quot/i);
});

it.each([';P1', 'P1;', 'P1;;P2', 'P1;  ;P2'])('does not silently drop an empty payment reference in %s', ids => {
  expect(() => parseSettlementCsv(csv(valid.replace('P1', ids)))).toThrow(/payment_ids/);
});

it('preserves the canonical row across BOM, CRLF, quoted values, escaped quotes and multiline notes', () => {
  const text = '\uFEFF' + header + ',memo\r\n\r\n' + valid.split(',').map(v => '"' + v + '"').join(',') +
    ',"line one, ""quoted""\r\nline two"\r\n';
  expect(parseSettlementCsv(text)).toEqual(parseSettlementCsv(csv(valid)));
});

it('reports the physical error line after a blank line and a multiline memo', () => {
  const text = header + ',memo\r\n\r\n' + valid + ',"line one\r\nline two"\r\n' +
    'b,2026-12-02,CAD,1200,100,0,0,1100,P2;,memo';
  expect(() => parseSettlementCsv(text)).toThrow(/line 5: payment_ids/);
});

it('refuses the entire malformed file before looking up payments or writing records', async () => {
  const calls = fakeClover([u => {
    const id = u.pathname.match(/\/payments\/(P[12])$/)?.[1];
    if (id) return { id, result: 'SUCCESS', amount: 1200, refunds: { elements: [] } };
  }]);
  await connect();
  const broken = csv(valid, 'b,2026-12-02,CAD,"12"00,100,0,0,1100,P2');
  const result = await importSettlements(MID, broken).catch(error => error);
  expect.soft(result).toBeInstanceOf(Error);
  expect.soft(calls.filter(c => c.path.includes('/payments/'))).toHaveLength(0);
  expect.soft(await recentSettlements(MID)).toEqual([]);
  expect.soft(await getStore().list('settlement_allocations', { merchantId: MID })).toEqual([]);
});

it('distinguishes blank lines from a row of empty fields', () => {
  expect(() => parseSettlementCsv(csv(valid, ',,,,,,,,'))).toThrow(/line 3: invalid settlement_id/);
  expect(parseSettlementCsv(csv('', valid, '  '))).toHaveLength(1);
});

it('refuses an unterminated quote and handles an escaped quote before the closing delimiter', () => {
  expect(() => parseSettlementCsv(header + ',memo\n' + valid + ',"open')).toThrow(/line 2: unterminated/);
  expect(parseSettlementCsv(header + ',memo\n' + valid + ',"end"""')).toEqual(parseSettlementCsv(csv(valid)));
});

it('refuses a malformed upload with HTTP 422, then accepts a corrected file exactly once', async () => {
  const calls = fakeClover([u => u.pathname.endsWith('/payments/P1')
    ? { id: 'P1', result: 'SUCCESS', amount: 1200, refunds: { elements: [] } } : undefined]);
  await connect();
  const session = signSession({ merchantId: MID, employeeId: 'EMPLOYEE0001', role: 'manager', name: 'Test' })!;
  const upload = (line: string) => {
    const form = new FormData();
    form.set('file', new Blob([csv(line)], { type: 'text/csv' }), 'statement.csv');
    return POST(new Request('https://app.example.ca/api/reconciliation/settlements', {
      method: 'POST', body: form, headers: { cookie: sessionCookieName() + '=' + encodeURIComponent(session) },
    }));
  };
  const refused = await upload(valid.replace('P1', '"P"1'));
  expect(refused.status).toBe(422);
  expect((await refused.json()).error).toMatch(/line 2:.*quote/);
  expect(calls.filter(c => c.path.includes('/payments/'))).toHaveLength(0);
  expect(await recentSettlements(MID)).toHaveLength(0);
  expect(await (await upload(valid)).json()).toMatchObject({ imported: 1, unchanged: 0 });
  expect(await (await upload(valid.replace('1200', '"1200"'))).json()).toMatchObject({ imported: 0, unchanged: 1 });
  expect(calls.filter(c => c.path.includes('/payments/'))).toHaveLength(1);
  expect(await recentSettlements(MID)).toHaveLength(1);
});
