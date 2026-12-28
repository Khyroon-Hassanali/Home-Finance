# HearthLedger — Backup, Reconciliation & Disaster Recovery

## 1. Automated Backups

- **Supabase Managed Backups**: Enable daily automated backups (and Point-in-Time Recovery / PITR on Pro plans) in Supabase Dashboard → Settings → Backups.
- **Independent Encrypted `pg_dump` (Recommended Weekly)**:
  ```bash
  pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges \
    --file="hearthledger-$(date +%Y-%m-%d).dump"
  ```
  Store encrypted copies off-site (e.g., S3/Backblaze B2 with Object Lock or encrypted cloud vault).

## 2. Ledger Integrity Reconciliation Check

Run this read-only SQL query periodically to verify the fundamental double-entry accounting invariant across every household and currency:

```sql
SELECT household_id, currency, SUM(signed_amount) AS net_imbalance
FROM public.ledger_entries
GROUP BY household_id, currency
HAVING ABS(SUM(signed_amount)) > 0.00000001;
```
**Expected result**: `0 rows`.

To verify `cached_balance` matches raw journal entries:

```sql
SELECT la.id, la.name, la.currency, la.cached_balance,
       COALESCE(SUM(le.signed_amount), 0) AS computed_balance
FROM public.ledger_accounts la
LEFT JOIN public.ledger_entries le ON le.ledger_account_id = la.id
GROUP BY la.id, la.name, la.currency, la.cached_balance
HAVING ABS(la.cached_balance - COALESCE(SUM(le.signed_amount), 0)) > 0.00000001;
```
**Expected result**: `0 rows`.

## 3. Restore Drill

1. Restore the latest `.dump` into an isolated staging PostgreSQL database using `pg_restore`.
2. Execute both integrity SQL queries above.
3. Verify row counts across `ledger_transactions`, `ledger_entries`, `expenses`, and `approval_records`.
