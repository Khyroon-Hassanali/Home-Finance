# SaaS, OAuth (Gmail & Outlook), and Billing Setup Guide

This guide covers the one-time dashboard steps required to enable Google (Gmail) sign-in,
Microsoft (Outlook) sign-in, and automated subscription billing for **HearthLedger**.

---

## 1. Supabase Auth URL Configuration

In **Supabase Dashboard → Authentication → URL Configuration**:

- **Site URL:** `https://home-finance-navy.vercel.app` (or your custom domain)
- **Additional Redirect URLs:**
  - `https://home-finance-navy.vercel.app/auth/callback`
  - `https://home-finance-navy.vercel.app/auth/callback?next=/onboarding?welcome=trial`
  - `http://localhost:3000/auth/callback` (for local dev)

Your Supabase OAuth callback URL (used in Google Cloud & Azure Portal below) is:

```
https://<YOUR-SUPABASE-PROJECT-REF>.supabase.co/auth/v1/callback
```

For this project (`fuwqiasfvutiuxnmdsbu`):

```
https://fuwqiasfvutiuxnmdsbu.supabase.co/auth/v1/callback
```

---

## 2. Enable Google (Gmail) Sign-In

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select a project.
2. Go to **APIs & Services → OAuth consent screen**, choose **External**, fill in app name (`HearthLedger`), support email, and save.
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
4. Choose **Web application**:
   - **Authorized JavaScript origins:** `https://home-finance-navy.vercel.app` and `http://localhost:3000`
   - **Authorized redirect URIs:** `https://fuwqiasfvutiuxnmdsbu.supabase.co/auth/v1/callback`
5. Copy the **Client ID** and **Client Secret**.
6. In **Supabase Dashboard → Authentication → Providers → Google**:
   - Toggle **Enable Sign in with Google** ON.
   - Paste the **Client ID** and **Client Secret**.
   - Click **Save**.

New Gmail users automatically get a `profiles` row, default `user_settings`, and are routed to `/onboarding?welcome=trial` to create their household with a **14-day free trial**.

---

## 3. Enable Microsoft (Outlook / Hotmail / Live) Sign-In

1. Open [Microsoft Entra / Azure Portal](https://portal.azure.com/) → **App registrations → New registration**.
2. Name: `HearthLedger`.
3. **Supported account types:** Choose **Accounts in any organizational directory and personal Microsoft accounts** (required so `@outlook.com`, `@hotmail.com`, and `@live.com` users can log in).
4. **Redirect URI:** Select **Web** and enter:
   `https://fuwqiasfvutiuxnmdsbu.supabase.co/auth/v1/callback`
5. Click **Register**. Copy the **Application (client) ID**.
6. Go to **Certificates & secrets → New client secret**, create a secret, and copy its **Value** (not the Secret ID).
7. In **Supabase Dashboard → Authentication → Providers → Azure**:
   - Toggle **Enable Sign in with Azure** ON.
   - Paste the **Application (client) ID** and **Secret Value**.
   - Leave **Azure Tenant URL** blank (or set `https://login.microsoftonline.com/common`) so personal Outlook accounts are accepted.
   - Click **Save**.

---

## 4. Enable Stripe Automated Card Billing (Optional)

Without Stripe environment variables, HearthLedger still runs cleanly: selecting a plan on `/billing` saves a real row in `public.billing_upgrade_requests` so you can collect payment via **Mobile Money (M-Pesa / Tigo Pesa / Airtel Money)** or bank transfer and activate the household manually in Supabase.

To enable instant card checkout via Stripe:

1. Create 3 recurring Products in Stripe with Monthly and Annual Prices matching `public.subscription_plans`:
   - `personal` (`Solo Budget`) — `$4.99/mo` or `$49/yr`
   - `household` (`Household Pro`) — `$9.99/mo` or `$99/yr`
   - `family_plus` (`Family & Diaspora Plus`) — `$19.99/mo` or `$199/yr`
2. Add these environment variables in Vercel (and `.env.local`):
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET`
   - `STRIPE_PRICE_PERSONAL_MONTHLY`
   - `STRIPE_PRICE_PERSONAL_ANNUAL`
   - `STRIPE_PRICE_HOUSEHOLD_MONTHLY`
   - `STRIPE_PRICE_HOUSEHOLD_ANNUAL`
   - `STRIPE_PRICE_FAMILY_PLUS_MONTHLY`
   - `STRIPE_PRICE_FAMILY_PLUS_ANNUAL`
   - `SUPABASE_SERVICE_ROLE_KEY` (required for `/api/billing/webhook`)
3. In Stripe Dashboard → **Developers → Webhooks**, add endpoint:
   `https://home-finance-navy.vercel.app/api/billing/webhook`
   Listen for events:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`

---

## 5. Custom SMTP Email (Recommended Before Public Launch)

Supabase's built-in email server has strict hourly rate limits suitable only for development. Before marketing publicly, connect **Resend**, **Postmark**, or **Amazon SES** in **Supabase Dashboard → Project Settings → Authentication → SMTP Settings**.
