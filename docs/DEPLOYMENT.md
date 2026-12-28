# HearthLedger — Production Deployment Guide

## 1. Create Supabase Project & Apply Migrations

1. Create a new project in [Supabase](https://supabase.com/).
2. Apply all SQL migrations **in order** via the Supabase SQL Editor or Supabase CLI (`supabase db push`):
   - `supabase/migrations/0001_extensions_and_enums.sql`
   - `supabase/migrations/0002_core_schema.sql`
   - `supabase/migrations/0003_rls_and_immutability.sql`
   - `supabase/migrations/0004_ledger_rpc_functions.sql`
   - `supabase/migrations/0005_rpc_enhancements.sql`
3. Verify the `receipts` private Storage bucket was created (Migration `0002` creates it automatically when the `storage` schema exists).
4. Add Storage RLS policies for `storage.objects` scoped to `bucket_id = 'receipts'` so members can only read/upload receipts inside their own household prefix (`(storage.foldername(name))[1]::uuid`):
   ```sql
   CREATE POLICY "Household members upload receipts"
   ON storage.objects FOR INSERT TO authenticated
   WITH CHECK (
     bucket_id = 'receipts'
     AND public.is_household_member(((storage.foldername(name))[1])::uuid)
   );

   CREATE POLICY "Household members view receipts"
   ON storage.objects FOR SELECT TO authenticated
   USING (
     bucket_id = 'receipts'
     AND public.is_household_member(((storage.foldername(name))[1])::uuid)
   );
   ```
5. In **Authentication → URL Configuration**:
   - Set **Site URL** to your production domain (e.g. `https://hearthledger.yourdomain.com`).
   - Add Redirect URL: `https://hearthledger.yourdomain.com/auth/callback`.

## 2. Configure Environment Variables (Vercel)

Copy keys from `.env.example` into Vercel Project Settings → Environment Variables:

| Variable | Scope | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Project URL from Supabase Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Used exclusively by `/api/cron/reminders` |
| `NEXT_PUBLIC_APP_URL` | Public | Production URL |
| `CRON_SECRET` | **Server-only** | Min 16 random chars (used by Vercel Cron Bearer auth) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public | Generate with `npx web-push generate-vapid-keys` |
| `VAPID_PRIVATE_KEY` | **Server-only** | Matching private VAPID key |
| `VAPID_SUBJECT` | Server | `mailto:you@yourdomain.com` |
| `WEBAUTHN_RP_ID` | Server | Bare domain (e.g. `hearthledger.yourdomain.com`) |
| `WEBAUTHN_RP_NAME` | Server | `HearthLedger` |
| `WEBAUTHN_ORIGIN` | Server | Full HTTPS origin (e.g. `https://hearthledger.yourdomain.com`) |

## 3. Deploy to Vercel

1. Push repository to GitHub.
2. Import the repository into [Vercel](https://vercel.com/).
3. Vercel automatically detects Next.js and loads `vercel.json` to schedule `/api/cron/reminders` daily at `06:00 UTC`.
4. Trigger deployment and verify:
   - `GET /api/health` returns `{ "status": "ok", "supabaseConfigured": true }`.
   - User registration, login, and `/onboarding` household creation succeed.
   - Install PWA on Android/iOS ("Add to Home Screen").
   - Enable App PIN and register a real WebAuthn passkey in `/settings` → Security.
