import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getStore } from '@/lib/core/store';
import { hooks } from '@/lib/domain';
import { PLATFORM, platformTotals, recordPlatformOrder, type PlatformOrder } from '@/lib/domain/books';
import { GIFT_MOVEMENTS, giftSummary, recordGiftEvent } from '@/lib/domain/giftcards';

const merchant = () => 'TEST' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
const day = '2026-11-01';
const placedAt = '2026-11-02T04:45:00.000Z'; // 23:45 on the 25-hour day in Montréal
const first = '2026-11-02T04:46:00.000Z';
const later = '2026-11-02T05:05:00.000Z';
const order = (mid: string) => ({ cloverMerchantId: mid, orderId: 'O1', channel: 'delivery',
  status: 'created', total: '24.95', tax: 3.25, tip: 2, placedAt });
const status = (mid: string, value: string) => ({ cloverMerchantId: mid, orderId: 'O1', status: value });
const send = (data: object, createdAt = first, type = 'order.created') =>
  hooks.onSuiteEvent!({ source: 'foodhub', type, createdAt, id: randomUUID(), data: { order: data } });
const gift = (mid: string, amountCents: unknown = 750, type = 'rew4rd.card_issued') => ({
  source: 'rew4rd', type: 'app.event', id: 'G1', createdAt: first,
  data: { type, data: { merchantId: mid, amountCents, customerRef: 'not-for-storage' } },
});
const saved = (mid: string) => getStore().get<PlatformOrder>(PLATFORM, mid + ':O1');
let mid: string;
beforeEach(() => { vi.stubEnv('DATABASE_URL', ''); mid = merchant(); });
afterEach(() => vi.unstubAllEnvs());

describe('platform accounting events', () => {
  it('a status-only delivery retains the original local date, channel, tax, tip and amount', async () => {
    await send(order(mid));
    await send(status(mid, 'completed'), later, 'order.status_changed');
    expect(await saved(mid)).toMatchObject({ at: placedAt, data: {
      status: 'completed', totalCents: 2495, taxCents: 325, tipCents: 200, placedAt, channel: 'delivery',
    } });
    expect(await platformTotals(mid, day, day)).toEqual([{ channel: 'delivery', orders: 1, totalCents: 2495 }]);
    expect(await platformTotals(mid, '2026-11-02', '2026-11-02')).toEqual([]);
  });

  it('a delayed creation cannot resurrect a cancelled order', async () => {
    await send({ ...order(mid), status: 'cancelled' }, later, 'order.status_changed');
    await send(order(mid), first);
    expect(await platformTotals(mid, day, day)).toEqual([]);
    expect((await saved(mid))?.data.status).toBe('cancelled');
  });

  it('keeps an existing cancellation when an older event carries an invalid time', async () => {
    await send({ ...order(mid), status: 'cancelled' }, later, 'order.status_changed');
    await expect(send(order(mid), 'bad')).rejects.toThrow(/order/i);
    expect(await platformTotals(mid, day, day)).toEqual([]);
  });

  it('leaves a previously cancelled order alone on a late creation with the same time', async () => {
    await send({ ...order(mid), status: 'cancelled' }, later, 'order.status_changed');
    await send(order(mid), later);
    expect(await platformTotals(mid, day, day)).toEqual([]);
  });

  it('keeps a cancelled legacy order when a creation is replayed', async () => {
    expect(await recordPlatformOrder({ ...order(mid), status: 'cancelled' })).toBe(true);
    await send(order(mid));
    expect(await platformTotals(mid, day, day)).toEqual([]);
  });

  it('rejects an empty status instead of reopening a failed order', async () => {
    await send({ ...order(mid), status: 'failed' }, first);
    await expect(send(status(mid, ''), later, 'order.status_changed')).rejects.toThrow(/order/i);
    expect(await platformTotals(mid, day, day)).toEqual([]);
  });

  it('accepts a later explicit status reversal with an exact decimal amount', async () => {
    await send({ ...order(mid), status: 'cancelled' }, first);
    await send({ ...status(mid, 'completed'), total: '19.990' }, later, 'order.status_changed');
    expect(await platformTotals(mid, day, day)).toEqual([{ channel: 'delivery', orders: 1, totalCents: 1999 }]);
  });

  it('allows a later explicit zero and preserves the other amounts', async () => {
    await send(order(mid));
    await send({ ...status(mid, 'completed'), total: 0, tip: '0.00' }, later, 'order.status_changed');
    expect((await saved(mid))?.data).toMatchObject({ totalCents: 0, taxCents: 325, tipCents: 0 });
  });

  it('rejects a partial first status for retry, then accepts it after creation', async () => {
    await expect(send(status(mid, 'completed'), later, 'order.status_changed')).rejects.toThrow(/order/i);
    expect(await saved(mid)).toBeNull();
    await send(order(mid));
    await send(status(mid, 'completed'), later, 'order.status_changed');
    expect((await saved(mid))?.data).toMatchObject({ status: 'completed', totalCents: 2495 });
  });

  it.each([true, null, [], 'oops', ' ', '1.005', '90071992547409.92'].map(total => ({ total })))('refuses an invalid total %j without overwriting a valid order', async ({ total }) => {
    await send(order(mid));
    const before = await saved(mid);
    expect(await recordPlatformOrder({ ...order(mid), total }, { createdAt: later, type: 'order.status_changed' })).toBe(false);
    expect(await saved(mid)).toEqual(before);
  });

  it.each(['2026-02-30T12:00:00Z', 'bad', '2026-11-01T22:00:00'])('rejects missing or ambiguous time zone and invalid dates %s', async placedAt => {
    expect(await recordPlatformOrder({ ...order(mid), placedAt })).toBe(false);
    expect(await saved(mid)).toBeNull();
  });

  it('canonicalizes offset times and never mixes two merchants sharing an order ID', async () => {
    const other = merchant();
    await send({ ...order(mid), placedAt: '2026-11-01T23:45:00-05:00' });
    await send({ ...order(other), total: '40.10' });
    expect((await saved(mid))?.at).toBe(placedAt);
    expect((await platformTotals(other, day, day))[0].totalCents).toBe(4010);
    expect((await platformTotals(mid, day, day))[0].totalCents).toBe(2495);
  });
});

describe('gift-card movements', () => {
  it.each([true, [10], '2e2', '1.0', ' '].map(amount => ({ amount })))('does not coerce %j into gift-card cents', async ({ amount }) => {
    expect(await recordGiftEvent(gift(mid, amount))).toBe(false);
    expect(await getStore().get(GIFT_MOVEMENTS, mid + ':G1')).toBeNull();
  });

  it.each(['not-a-time', '2026-02-30T10:15:00Z', '2026-12-01T11:00:00'])('never invents a movement date for %s', async createdAt => {
    expect(await recordGiftEvent({ ...gift(mid), createdAt })).toBe(false);
    expect(await getStore().get(GIFT_MOVEMENTS, mid + ':G1')).toBeNull();
  });

  it('accepts an identical retry but never replaces a movement with conflicting evidence', async () => {
    expect(await recordGiftEvent(gift(mid, '750'))).toBe(true);
    expect(await recordGiftEvent(gift(mid))).toBe(true);
    expect(await recordGiftEvent(gift(mid, 900))).toBe(false);
    expect(await recordGiftEvent(gift(mid, 750, 'rew4rd.card_redeemed'))).toBe(false);
    expect(await recordGiftEvent({ ...gift(mid), createdAt: later })).toBe(false);
    const record = await getStore().get(GIFT_MOVEMENTS, mid + ':G1');
    expect(record?.data).toEqual({ amountCents: 750, at: first, eventId: 'G1', kind: 'issued' });
  });

  it('rejects an empty reference and unrecognized event names', async () => {
    expect(await recordGiftEvent({ ...gift(mid), id: ' ' })).toBe(false);
    expect(await recordGiftEvent(gift(mid, 500, 'constructor'))).toBe(false);
    expect(await getStore().merchantCounts(mid)).toEqual({});
  });
});

const testUrl = process.env.SETTLEMENT_TEST_DATABASE_URL;
for (const backend of ['memory', 'postgres']) {
  it.skipIf(backend === 'postgres' && !testUrl)(backend + ' serializes competing events without mixing merchants or moving the sale', async () => {
    if (backend === 'postgres') vi.stubEnv('DATABASE_URL', testUrl!);
    await getStore().merchantCounts(mid);
    await send(order(mid));
    await Promise.all([
      send(status(mid, 'cancelled'), later, 'order.status_changed'),
      send({ ...order(mid), status: 'completed' }, first, 'order.status_changed'),
    ]);
    expect(await saved(mid)).toMatchObject({ at: placedAt, data: { status: 'cancelled', totalCents: 2495 } });
    expect(await platformTotals(mid, day, day)).toEqual([]);
    const winner = await Promise.all([recordGiftEvent(gift(mid, 750)), recordGiftEvent(gift(mid, 900))]);
    expect(winner.filter(Boolean)).toHaveLength(1);
    const amount = winner[0] ? 750 : 900;
    const other = merchant();
    expect(await recordGiftEvent(gift(other, 123))).toBe(true);
    expect(await giftSummary(mid, day, day)).toMatchObject({ issuedCents: amount, movements: 1 });
    expect(await giftSummary(other, day, day)).toMatchObject({ issuedCents: 123, movements: 1 });
    expect(await getStore().merchantCounts(mid)).toMatchObject({ platform_orders: 1, gift_movements: 1 });
  }, 30_000);
}
