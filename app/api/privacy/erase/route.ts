import { isCtx, requireMerchant } from '@/lib/core/guard';
import { fail, ok } from '@/lib/core/http';
import { getStore } from '@/lib/core/store';

export const dynamic = 'force-dynamic';

// A business-wide erasure requires a documented retention review (master specification §6).
// A repeated request keeps its original timestamp in both PostgreSQL and the development store.
const to = (path: string) => new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  const c = await requireMerchant(req, 'base', { action: 'privacy.erase' });
  if (!isCtx(c)) return c;
  if (!c.verified || c.role !== 'owner') return fail('A verified Clover owner is required to request business-wide erasure.', 403);
  let confirm = '';
  try { confirm = String((await req.formData()).get('confirm') ?? '').trim(); } catch { return fail('Send the form with confirm=<merchant ID>.', 400); }
  const browser = /text\/html/.test(req.headers.get('accept') ?? '');
  if (confirm !== c.merchantId) return browser ? to('/app/privacy?error=confirm') : fail('Type the merchant ID exactly to confirm.', 400);
  const key = `m:${c.merchantId}:privacy:erasure-request`;
  await getStore().claim(key, { requestedAt: new Date().toISOString(), status: 'pending_review' });
  return browser ? to('/app/privacy') : ok({ status: 'pending_review' }, 202);
}
