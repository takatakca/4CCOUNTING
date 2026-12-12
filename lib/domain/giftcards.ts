// Premium — REW4RDS gift cards as the books see them.
//  Selling a gift card is not a sale: the money is owed to the cardholder (a liability) until the card is used; the
//  sale is recognised when the card is redeemed. REW4RDS (takatakca/REW4RD) announces each movement through Food Hub
//  ("rew4rd.card_issued", "rew4rd.card_redeemed"; "rew4rd.card_reloaded" is accepted for when REW4RDS sends it).
//  4CCOUNTING keeps the movement only — kind, amount, time — never the cardholder reference (Loi 25: no personal
//  information it does not need).
//  Cross-check: redemptions announced by REW4RDS vs. Clover payments made with the REW4RDS tender, same period.
import type { SuiteEvent } from '../hooks';
import { getStore } from '../core/store';
import { localDayRange } from '../core/time';

export const GIFT_MOVEMENTS = 'gift_movements';
export type GiftKind = 'issued' | 'reloaded' | 'redeemed';
const KINDS: Record<string, GiftKind> = { 'rew4rd.card_issued': 'issued', 'rew4rd.card_reloaded': 'reloaded', 'rew4rd.card_redeemed': 'redeemed' };
export interface GiftMovement { kind: GiftKind; amountCents: number; at: string; eventId: string }

const MERCHANT = /^[A-Z0-9]{6,20}$/;

/** A suite event from REW4RDS → one stored movement. Anything else, or malformed, is ignored (returns false). */
export async function recordGiftEvent(e: SuiteEvent): Promise<boolean> {
  if (e?.type !== 'app.event' || e.source !== 'rew4rd') return false;
  const kind = KINDS[String(e.data?.type ?? '')];
  const d = e.data?.data;
  const mid = typeof d?.merchantId === 'string' ? d.merchantId : '';
  const amountCents = Number(d?.amountCents);
  if (!kind || !MERCHANT.test(mid) || !Number.isSafeInteger(amountCents) || amountCents <= 0) return false;
  const at = Number.isNaN(Date.parse(e.createdAt)) ? new Date().toISOString() : new Date(e.createdAt).toISOString();
  const movement: GiftMovement = { kind, amountCents, at, eventId: String(e.id) };
  await getStore().put(GIFT_MOVEMENTS, `${mid}:${movement.eventId}`, mid, movement, at);
  return true;
}

export interface GiftSummary {
  issuedCents: number; reloadedCents: number; redeemedCents: number;
  /** issued + reloaded − redeemed over the period: how much the amount owed to cardholders changed. */
  liabilityChangeCents: number;
  movements: number;
  first: string | null; last: string | null;
}

export async function giftSummary(mid: string, from: string, to: string): Promise<GiftSummary> {
  const since = new Date(localDayRange(from)[0]).toISOString();
  const until = new Date(localDayRange(to)[1]).toISOString();
  const list = (await getStore().list<GiftMovement>(GIFT_MOVEMENTS, { merchantId: mid, since, until, limit: 10_000 })).map((d) => d.data);
  const total = (k: GiftKind) => list.filter((m) => m.kind === k).reduce((s, m) => s + m.amountCents, 0);
  const issuedCents = total('issued'); const reloadedCents = total('reloaded'); const redeemedCents = total('redeemed');
  const times = list.map((m) => m.at).sort();
  return { issuedCents, reloadedCents, redeemedCents, liabilityChangeCents: issuedCents + reloadedCents - redeemedCents, movements: list.length, first: times[0] ?? null, last: times.at(-1) ?? null };
}

/** Has REW4RDS ever reported a movement for this merchant? (Tells "nothing this period" from "not connected yet".) */
export async function giftEverSeen(mid: string): Promise<boolean> {
  return (await getStore().list<GiftMovement>(GIFT_MOVEMENTS, { merchantId: mid, limit: 1 })).length > 0;
}
