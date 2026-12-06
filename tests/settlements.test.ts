import { describe, expect, it } from 'vitest';
import { parseSettlementCsv } from '@/lib/domain/settlements';

describe('settlement statement import contract', () => {
  it('accepts normalized CAD statements with integer cents and payment references', () => {
    const rows = parseSettlementCsv([
      'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids',
      'dep-001,2026-12-01,CAD,10000,250,500,0,9250,pay-1;pay-2',
    ].join('\n'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ settlementId: 'dep-001', grossCents: 10000, feesCents: 250, refundsCents: 500, netCents: 9250, paymentIds: ['pay-1', 'pay-2'] });
    expect(rows[0].rowSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects unknown currencies, incomplete values and arithmetic mismatches', () => {
    const header = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids';
    expect(() => parseSettlementCsv([header, 'd1,2026-12-01,USD,10000,250,500,0,9250,p1'].join('\n'))).toThrow(/only CAD/);
    expect(() => parseSettlementCsv([header, 'd1,2026-12-01,CAD,10000,,500,0,9500,p1'].join('\n'))).toThrow(/integer/);
    expect(() => parseSettlementCsv([header, 'd1,2026-12-01,CAD,10000,250,500,0,9000,p1'].join('\n'))).toThrow(/must equal net/);
  });

  it('rejects repeated settlement IDs and repeated payment allocations in one file', () => {
    const header = 'settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids';
    expect(() => parseSettlementCsv([header, 'd1,2026-12-01,CAD,10000,250,500,0,9250,p1', 'd1,2026-12-02,CAD,10000,250,500,0,9250,p2'].join('\n'))).toThrow(/duplicate settlement_id/);
    expect(() => parseSettlementCsv([header, 'd1,2026-12-01,CAD,10000,250,500,0,9250,p1', 'd2,2026-12-02,CAD,10000,250,500,0,9250,p1'].join('\n'))).toThrow(/appears more than once/);
  });
});
