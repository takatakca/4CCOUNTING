import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getStore } from '@/lib/core/store';
import { PLATFORM, platformTotals } from '@/lib/domain/books';
import { GIFT_MOVEMENTS, giftSummary } from '@/lib/domain/giftcards';
import { fakeClover, MID } from './helpers';

const date = '2026-11-01';
const at = '2026-11-01T13:00:00.000Z';
beforeEach(() => { fakeClover(); });
afterEach(() => vi.unstubAllGlobals());

it('keeps all 10,001 gift events in memory when timestamps tie', async () => {
  const store = getStore();
  for (let i = 0; i < 10001; i++) {
    await store.put(GIFT_MOVEMENTS, MID + i, MID, { kind: 'issued', amountCents: 7, at }, at);
  }
  expect(await giftSummary(MID, date, date)).toMatchObject({
    movements: 10001, issuedCents: 70007, liabilityChangeCents: 70007, first: at, last: at,
  });
}, 30000);

it('rejects an unsafe channel total instead of rounding it to a different cent', async () => {
  for (const totalCents of [Number.MAX_SAFE_INTEGER, 2]) {
    await getStore().put(PLATFORM, MID + totalCents, MID, { channel: 'delivery', status: 'completed', totalCents }, at);
  }
  await expect(platformTotals(MID, date, date)).rejects.toThrow(/unsafe integer/);
});

it('checks the net change in gift liability even when individual groups fit', async () => {
  const store = getStore();
  await store.put(GIFT_MOVEMENTS, 'one', MID, { kind: 'issued', amountCents: Number.MAX_SAFE_INTEGER, at }, at);
  await store.put(GIFT_MOVEMENTS, 'two', MID, { kind: 'reloaded', amountCents: 2, at }, at);
  await expect(giftSummary(MID, date, date)).rejects.toThrow(/unsafe integer/);
  await store.put(GIFT_MOVEMENTS, 'three', MID, { kind: 'redeemed', amountCents: 2, at }, at);
  expect((await giftSummary(MID, date, date)).liabilityChangeCents).toBe(Number.MAX_SAFE_INTEGER);
});

it('cannot combine merchants through a missing report identifier', async () => {
  await expect(platformTotals('', date, date)).rejects.toThrow(/merchant/);
  await expect(giftSummary('', date, date)).rejects.toThrow(/merchant/);
});
