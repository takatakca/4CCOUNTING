# Settlement import contract

The settlement import accepts a normalized CSV. It does not guess vendor column names or infer missing values.

Required header:
`settlement_id,settled_at,currency,gross_cents,fees_cents,refunds_cents,adjustments_cents,net_cents,payment_ids`

Rules:
- A quoted field starts with a double quote. Double any literal quotes inside it. Only spaces or tabs may appear between the closing quote and the delimiter or end of record.
- Empty payment references, including a trailing semicolon, invalidate the file. Blank lines are ignored. Rows made of delimiters are rejected.
- Validation runs on the full file before any payment lookup or settlement write. Row errors use the physical starting line, including blank lines and line breaks inside quoted fields.
- Currency is CAD only.
- All money fields are integer cents; `adjustments_cents` may be negative.
- `net_cents = gross_cents - fees_cents - refunds_cents + adjustments_cents`.
- `payment_ids` is a semicolon-separated list of Clover payment IDs, each allocated once.
- Each payment is fetched from the authenticated merchant-scoped Clover API and must be successful.
- Statement gross and refunds must equal the corresponding Clover payment totals.
- Source and row SHA-256 hashes are retained; conflicting re-imports are refused.
- The import only reads Clover and writes the merchant's PostgreSQL-backed app records. A successful result means payment gross and refunds match the listed Clover payment IDs. Fees and adjustments are accepted from the statement and checked only arithmetically; the bank deposit itself is not independently confirmed by this import.

Download a blank template at `/api/reconciliation/template`. Upload the filled CSV to `/api/reconciliation/settlements` from the authenticated Premium dashboard.

The normalized CSV is an integration contract, not a claim that Clover provides this exact export format. Map the merchant's actual settlement report with the accountant before importing it.

PostgreSQL commits each uploaded statement and its payment allocations together. Concurrent uploads for a merchant are serialized during the write. Re-importing identical rows preserves their original source hashes. A conflict rolls back the entire upload. Set SETTLEMENT_TEST_DATABASE_URL to a disposable PostgreSQL database to include the transaction regression in the test suite.
