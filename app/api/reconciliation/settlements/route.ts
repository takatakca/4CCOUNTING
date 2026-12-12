import { isCtx, requireMerchant } from '@/lib/core/guard';
import { fail, ok } from '@/lib/core/http';
import { importSettlements, recentSettlements } from '@/lib/domain/settlements';

export const dynamic = 'force-dynamic';

// Back to the Premium screen with a RELATIVE Location: behind Coolify's reverse proxy `req.url` carries the container's
// internal host, so an absolute URL built from it would send the merchant to an address that does not answer
// (same correction as the language route, PR #5).
const back = (query: Record<string, string | number>) =>
  new Response(null, { status: 303, headers: { Location: `/app/settlements?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`, 'Cache-Control': 'no-store' } });
const fromBrowserForm = (req: Request) => /text\/html/.test(req.headers.get('accept') ?? '');

export async function GET(req: Request) {
  const ctx = await requireMerchant(req, 'premium', { action: 'reconciliation.view', audit: 'always' });
  if (!isCtx(ctx)) return ctx;
  try {
    return ok({ settlements: await recentSettlements(ctx.merchantId) });
  } catch {
    return fail('Could not read settlement records.', 500);
  }
}

export async function POST(req: Request) {
  const ctx = await requireMerchant(req, 'premium', { action: 'reconciliation.import' });
  if (!isCtx(ctx)) return ctx;
  const browser = fromBrowserForm(req);
  const refuse = (message: string, status: number) => (browser ? back({ error: message.slice(0, 300) }) : fail(message, status));
  let form: FormData;
  try { form = await req.formData(); } catch { return refuse('Upload a CSV file using multipart/form-data.', 400); }
  const file = form.get('file');
  if (!file || typeof file !== 'object' || typeof (file as File).text !== 'function') return refuse('Select a settlement CSV file.', 400);
  const uploaded = file as File;
  if (uploaded.size > 2 * 1024 * 1024) return refuse('The settlement CSV must not exceed 2 MB.', 413);
  try {
    const csv = await uploaded.text();
    const result = await importSettlements(ctx.merchantId, csv);
    return browser ? back({ imported: result.imported, unchanged: result.unchanged }) : ok({ imported: result.imported, unchanged: result.unchanged });
  } catch (error) {
    return refuse(error instanceof Error ? error.message : 'Settlement import failed.', 422);
  }
}
