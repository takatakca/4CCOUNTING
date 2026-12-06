import { isCtx, requireMerchant } from '@/lib/core/guard';
import { fail, ok } from '@/lib/core/http';
import { importSettlements, recentSettlements } from '@/lib/domain/settlements';

export const dynamic = 'force-dynamic';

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
  let form: FormData;
  try { form = await req.formData(); } catch { return fail('Upload a CSV file using multipart/form-data.'); }
  const file = form.get('file');
  if (!file || typeof file !== 'object' || typeof (file as File).text !== 'function') return fail('Select a settlement CSV file.');
  const uploaded = file as File;
  if (uploaded.size > 2 * 1024 * 1024) return fail('The settlement CSV must not exceed 2 MB.', 413);
  try {
    const csv = await uploaded.text();
    const result = await importSettlements(ctx.merchantId, csv);
    return Response.redirect(new URL(`/app/settlements?imported=${result.imported}&unchanged=${result.unchanged}`, req.url), 303);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Settlement import failed.';
    return fail(message, 422);
  }
}
