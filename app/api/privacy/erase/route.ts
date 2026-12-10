import { isCtx, requireMerchant } from '@/lib/core/guard';
import { fail } from '@/lib/core/http';
import { getStore } from '@/lib/core/store';

export const dynamic = 'force-dynamic';

// Loi 25 — right to erasure, self-serve. POST (form) with confirm=<the Clover merchant ID>, owner by default
// (privacy.erase). Deletes EVERY record 4CCOUNTING keeps for this merchant: settlements, platform orders, gift-card
// movements, audit log, settings and the sealed Clover tokens. Clover's own data is untouched (4CCOUNTING only reads it).
// Opening the app from Clover afterwards starts from nothing; uninstalling in Clover stops all reading.
const to = (path: string) => new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  const c = await requireMerchant(req, 'base', { action: 'privacy.erase' });
  if (!isCtx(c)) return c;
  let confirm = '';
  try { confirm = String((await req.formData()).get('confirm') ?? '').trim(); } catch { return fail('Send the form with confirm=<merchant ID>.', 400); }
  const browser = /text\/html/.test(req.headers.get('accept') ?? '');
  if (confirm !== c.merchantId) return browser ? to('/app/privacy?error=confirm') : fail('Type the merchant ID exactly to confirm.', 400);
  await getStore().purgeMerchant(c.merchantId);
  return browser ? to('/?erased=1') : new Response(null, { status: 204 });
}
