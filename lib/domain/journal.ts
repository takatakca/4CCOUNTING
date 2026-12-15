// VIP — ready-to-import journal entries: one balanced entry per day, built from the same day books as the sales journal.
//   Debit  what came in, by tender class (card receivable, cash, REW4RDS gift-card liability used, other tenders)
//   Credit net sales, GST payable, QST payable, other taxes payable, tips owed to staff
//   Both sides = gross + tips − refunds, so every entry balances to the cent (a negative side moves to the other column).
// The accounts are SUGGESTED names: the merchant's accountant maps each key to their own chart of accounts before any
// real import. Platform sales (Food Hub) are not in these entries: the platforms collect and pay them.
import type { DayBook, TenderClass } from './books';
import { decimalCents, requireCents } from './report-cents';

export type AccountKey = 'CARD_RECEIVABLE' | 'CASH' | 'GIFT_CARD_LIABILITY' | 'OTHER_TENDERS' | 'SALES' | 'GST_PAYABLE' | 'QST_PAYABLE' | 'OTHER_TAX_PAYABLE' | 'TIPS_PAYABLE';
export const ACCOUNTS: Record<AccountKey, { fr: string; en: string }> = {
  CARD_RECEIVABLE: { fr: 'Sommes à recevoir — cartes (Clover)', en: 'Card receivable (Clover)' },
  CASH: { fr: 'Encaisse', en: 'Cash on hand' },
  GIFT_CARD_LIABILITY: { fr: 'Passif — cartes-cadeaux REW4RDS', en: 'Gift-card liability (REW4RDS)' },
  OTHER_TENDERS: { fr: 'Autres modes de paiement à recevoir', en: 'Other tenders receivable' },
  SALES: { fr: 'Ventes', en: 'Sales' },
  GST_PAYABLE: { fr: 'TPS à payer', en: 'GST payable' },
  QST_PAYABLE: { fr: 'TVQ à payer', en: 'QST payable' },
  OTHER_TAX_PAYABLE: { fr: 'Autres taxes à payer', en: 'Other taxes payable' },
  TIPS_PAYABLE: { fr: 'Pourboires à remettre', en: 'Tips payable' },
};
const DEBIT_OF: Record<TenderClass, AccountKey> = { card: 'CARD_RECEIVABLE', cash: 'CASH', gift: 'GIFT_CARD_LIABILITY', other: 'OTHER_TENDERS' };

export interface JournalLine { entryId: string; date: string; account: AccountKey; debitCents: number; creditCents: number }

/** The day's entry, or [] for a day without payments or refunds. */
export function dayEntry(d: DayBook): JournalLine[] {
  const entryId = `4CC-${d.date}`;
  const raw: Array<[AccountKey, number]> = [
    ...(Object.keys(DEBIT_OF) as TenderClass[]).map((c): [AccountKey, number] => [DEBIT_OF[c], d.received?.[c] ?? 0]),
    ['SALES', -d.netSalesCents], ['GST_PAYABLE', -d.gstCents], ['QST_PAYABLE', -d.qstCents], ['OTHER_TAX_PAYABLE', -d.otherTaxCents], ['TIPS_PAYABLE', -d.tipCents],
  ];
  return raw.filter(([, v]) => v !== 0).map(([account, v]) => ({ entryId, date: d.date, account, debitCents: v > 0 ? v : 0, creditCents: v < 0 ? -v : 0 }));
}

export function journal(days: DayBook[]): JournalLine[] {
  return days.flatMap(dayEntry);
}

/** Debits − credits per entry; every value is 0 when the books are consistent. */
export function imbalance(lines: JournalLine[]): Record<string, number> {
  const out = new Map<string, bigint>();
  for (const l of lines) out.set(l.entryId, (out.get(l.entryId) ?? 0n) + BigInt(requireCents(l.debitCents)) - BigInt(requireCents(l.creditCents)));
  return Object.fromEntries([...out].map(([key, value]) => [key, requireCents(Number(value))]));
}

const cad = decimalCents;
export function journalCsv(lines: JournalLine[], lang: 'fr' | 'en'): string {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ['entry_id', 'date', 'account_key', 'account_name', 'description', 'debit', 'credit'];
  const rows = lines.map((l) => [l.entryId, l.date, l.account, ACCOUNTS[l.account][lang], lang === 'en' ? `Clover sales ${l.date} (4CCOUNTING)` : `Ventes Clover du ${l.date} (4CCOUNTING)`, l.debitCents ? cad(l.debitCents) : '', l.creditCents ? cad(l.creditCents) : '']);
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}
