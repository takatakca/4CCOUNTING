import { isCtx, requireMerchant } from '@/lib/core/guard';
import { fail } from '@/lib/core/http';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ctx = await requireMerchant(req, 'premium', { action: 'reconciliation.view' });
  if (!isCtx(ctx)) return ctx;
  const csv = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids\n';
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="4ccounting-settlement-template.csv"', 'cache-control': 'no-store' } });
}
