// VIP — anomalies over a period, computed on demand from the day books (and REW4RDS movements when they exist).
// Each flag names the day and what to look at; nothing is changed and nothing is sent anywhere.
import type { DayBook } from './books';
import type { GiftSummary } from './giftcards';

export type AnomalyKind = 'estimated_tax' | 'high_refunds' | 'untaxed_sales' | 'unknown_tender' | 'negative_cash' | 'gift_mismatch';
export interface Anomaly { kind: AnomalyKind; date: string | null; severity: 'warn' | 'stop'; valueCents: number; fr: string; en: string }

/** Refunds above this share of the day's gross are flagged. */
export const REFUND_SHARE = 0.1;

const fmt = (c: number) => (c / 100).toFixed(2);

export function findAnomalies(days: DayBook[], gift?: { summary: GiftSummary; seen: boolean }): Anomaly[] {
  const out: Anomaly[] = [];
  for (const d of days) {
    if (!d.payments && !d.refundsCents) continue;
    if (d.estimatedTax) out.push({ kind: 'estimated_tax', date: d.date, severity: 'warn', valueCents: d.gstCents + d.qstCents, fr: 'Des paiements n’indiquent pas leurs taux de taxe : TPS/TVQ réparties par estimation (5 : 9,975). Vérifiez les taux dans Clover.', en: 'Some payments do not list their tax rates: GST/QST split by estimate (5 : 9.975). Check the rates in Clover.' });
    if (d.grossCents > 0 && d.refundsCents > d.grossCents * REFUND_SHARE) out.push({ kind: 'high_refunds', date: d.date, severity: 'warn', valueCents: d.refundsCents, fr: `Remboursements élevés : ${fmt(d.refundsCents)} $ pour ${fmt(d.grossCents)} $ de ventes brutes (plus de ${REFUND_SHARE * 100} %).`, en: `High refunds: $${fmt(d.refundsCents)} against $${fmt(d.grossCents)} gross (over ${REFUND_SHARE * 100}%).` });
    if (d.grossCents > 0 && d.gstCents + d.qstCents + d.otherTaxCents === 0) out.push({ kind: 'untaxed_sales', date: d.date, severity: 'warn', valueCents: d.grossCents, fr: 'Ventes sans aucune taxe perçue ce jour-là : normal pour des produits détaxés, sinon vérifiez la configuration des taxes.', en: 'Sales with no tax collected that day: fine for zero-rated goods, otherwise check the tax setup.' });
    if ((d.received?.other ?? 0) !== 0) out.push({ kind: 'unknown_tender', date: d.date, severity: 'warn', valueCents: d.received.other, fr: `${fmt(d.received.other)} $ reçus par un mode de paiement que 4CCOUNTING ne classe pas (ni carte, ni comptant, ni carte-cadeau REW4RDS) : à associer à un compte.`, en: `$${fmt(d.received.other)} received through a tender 4CCOUNTING does not classify (not card, cash or REW4RDS gift card): map it to an account.` });
    if ((d.received?.cash ?? 0) < 0) out.push({ kind: 'negative_cash', date: d.date, severity: 'stop', valueCents: d.received.cash, fr: `Le comptant de la journée est négatif (${fmt(d.received.cash)} $) : remboursements ou remises en argent supérieurs aux ventes au comptant.`, en: `The day's cash is negative ($${fmt(d.received.cash)}): refunds or cash-back exceed cash sales.` });
  }
  if (gift?.seen) {
    const tender = days.reduce((s, d) => s + (d.received?.gift ?? 0), 0);
    const gap = tender - gift.summary.redeemedCents;
    if (gap !== 0) out.push({ kind: 'gift_mismatch', date: null, severity: 'warn', valueCents: gap, fr: `Cartes-cadeaux : ${fmt(tender)} $ payés avec le mode REW4RDS dans Clover, ${fmt(gift.summary.redeemedCents)} $ d’échanges annoncés par REW4RDS (écart ${fmt(gap)} $). Un échange hors caisse ou un paiement sans échange peut l’expliquer.`, en: `Gift cards: $${fmt(tender)} paid with the REW4RDS tender in Clover, $${fmt(gift.summary.redeemedCents)} of redemptions reported by REW4RDS (gap $${fmt(gap)}). A redemption outside the register or a payment without a redemption can explain it.` });
  }
  return out;
}
