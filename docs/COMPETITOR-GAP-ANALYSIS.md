# 4CCOUNTING — competitor gap analysis

**Reviewed:** 2026-12-06  
**Direct reference:** MarginEdge, including its published Clover integration.  
**Scope:** public product claims only; no competitor account or customer data accessed.

## Verified competitor capabilities

MarginEdge publicly describes:
- Clover sales ingestion combined with digitized supplier invoices.
- Invoice processing from photos, emailed files, uploads and EDI, with SKU/vendor coding.
- Food-cost and daily controllable P&L reporting.
- Inventory counts, theoretical-vs-actual usage, recipe costing and menu profitability analysis.
- Vendor price movement alerts, order management and bill-pay capabilities.
- Labour summaries by category, employee and job title.
- An AI assistant ("Tom") and an AI connector for external assistants.
- Accounting integrations that synchronize sales journals, invoice expenses, payments and inventory adjustments.

Sources:
- https://www.marginedge.com/integration/clover
- https://www.marginedge.com/
- https://www.marginedge.com/how-it-works
- https://www.marginedge.com/ob-accounting
- https://www.marginedge.com/blog/smarter-operations-stronger-margins-a-look-at-whats-new-at-marginedge-in-2026

The vendor states a public price of US$350 per month per location on its homepage. Pricing and product availability can change; this is not a price recommendation.

## Current 4CCOUNTING gap, checked against this repository

Already present: Clover sales books, GST/QST split, tips/refunds/tenders, date-range CSV, and Food Hub platform-order summaries.

Still absent or not evidenced in the current source: supplier invoice capture/OCR, accounts payable, vendor statement reconciliation, inventory counts, recipe costing, theoretical-vs-actual usage, menu engineering, vendor price alerts, labour-cost reporting, bank reconciliation, a general ledger, financial statements and an AI data assistant.

## What this change adds

A production-oriented, merchant-scoped settlement statement import:
- Strict normalized CSV contract, integer cents, CAD only and explicit payment IDs.
- SHA-256 provenance for source file and each normalized row.
- Exact read-only Clover payment lookups for every referenced payment.
- Gross and refund totals must match Clover before any record is persisted.
- Net arithmetic is checked; repeated IDs and payment allocations are rejected.
- Existing source records are never silently overwritten.
- Premium-tier server-side authorization and an audit-marked read endpoint.
- No writes to Clover, no simulated settlement records, no test merchant, no external email and no automatic payout execution.

This implementation does not assume a Clover payout endpoint. It reconciles a statement supplied in the documented normalized format against exact Clover payment IDs. Gross and refunds are independently checked against Clover; fees and adjustments are accepted from the statement and checked arithmetically, while the bank deposit itself remains a separate reconciliation. A real statement export still needs to be mapped to this template by the merchant/accountant before import.

## Competitive additions to prioritize next

1. Supplier invoice capture with source file hash, OCR extraction proposals, vendor/SKU normalization and human approval before AP posting.
2. Inventory counts + recipe costing + theoretical-vs-actual usage and menu contribution analysis.
3. ST4FF labour actuals alongside Clover sales for prime-cost and labour-percent reporting.
4. Vendor price-change alerts and budget thresholds.
5. An AI question interface over merchant-authorized accounting records, strictly read-only and grounded in source references.

Do not claim these capabilities as live until their code, provider contracts, permissions and production evidence exist.
