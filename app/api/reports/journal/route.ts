import { isCtx, requireMerchant } from '@/lib/core/guard';
import { fail } from '@/lib/core/http';
import { isDate, localDate } from '@/lib/core/time';
import { rangeBooks } from '@/lib/domain/books';
import { imbalance, journal, journalCsv } from '@/lib/domain/journal';

export const dynamic = 'force-dynamic';

// VIP — GET ?from&to[&lang=en] → journal entries CSV (one balanced entry per day, suggested account names to map in
// the accountant's own chart). journal.export, always logged. Refuses to hand out an entry that does not balance.
export async function GET(req: Request) {
  const c = await requireMerchant(req, 'vip', { action: 'journal.export', audit: 'always' });
  if (!isCtx(c)) return c;
  const q = new URL(req.url).searchParams;
  const from = q.get('from') ?? localDate(); const to = q.get('to') ?? from;
  if (!isDate(from) || !isDate(to)) return fail('from / to must be YYYY-MM-DD');
  const r = await rangeBooks(c.merchantId, from, to, 400);
  if (!r.ok) return fail(r.error);
  const lines = journal(r.days);
  const off = Object.entries(imbalance(lines)).filter(([, v]) => v !== 0);
  if (off.length) return fail(`Unbalanced entries: ${off.map(([id, v]) => `${id} (${v})`).join(', ')}`, 500);
  const lang = q.get('lang') === 'en' ? 'en' : 'fr';
  return new Response(journalCsv(lines, lang), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="4ccounting-ecritures-${from}_${to}.csv"`, 'cache-control': 'no-store' } });
}
