-- HearthLedger Migration 0011: Modular Household Setup (Checkboxes) & Redefined Plans
-- Allows households to choose any combination of Cash Envelopes, Category Budgets,
-- Cash Custody, Savings Approvals, Money Requests, Multi-Currency/Crypto, and Daily Reconciliation.

-- 1. Add enabled_modules JSONB configuration to households
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS enabled_modules jsonb NOT NULL DEFAULT '{
    "envelopes": true,
    "budgets": true,
    "cash_custody": true,
    "savings_approvals": true,
    "money_requests": true,
    "multi_currency": true,
    "daily_reconciliation": true
  }'::jsonb;

-- 2. Redefine the 3 commercial plans to match modular household finance
INSERT INTO public.subscription_plans (
  code, name, tagline,
  monthly_price_usd, annual_price_usd,
  monthly_price_tzs, annual_price_tzs,
  max_members, max_accounts, max_envelopes, max_households,
  features, is_popular, sort_order, is_active
) VALUES
  (
    'personal',
    'Starter',
    'Choose your budgeting style — cash envelopes, category budgets, or simple expense tracking.',
    3.99, 39.00,
    7000, 70000,
    1, 6, 20, 1,
    '{"highlights": ["1 member workspace", "Choose Cash Envelopes, Category Budgets, or both", "Up to 6 bank, cash & mobile accounts", "Up to 20 budgets or envelopes + sinking funds", "Personal savings goals & immutable ledger", "All 8 custom color themes, CSV exports & mobile PWA"]}'::jsonb,
    false, 1, true
  ),
  (
    'household',
    'Household Pro',
    'Shared household finance with modular budgets, cash custody, reimbursements, and dual approvals.',
    8.99, 89.00,
    16000, 160000,
    6, 30, 60, 2,
    '{"highlights": ["Up to 6 household members with custom roles", "All modular options: Envelopes, Budgets, or both", "Cash custody & spending missions + reimbursements", "Dual-approval shared savings & money requests", "Multi-currency FX rates + segregated crypto", "Daily cash reconciliation + CSV, Excel & PDF exports"]}'::jsonb,
    true, 2, true
  ),
  (
    'family_plus',
    'Family & Global Plus',
    'Unlimited modular finance for extended families, multi-home setups, and cross-border households.',
    17.99, 179.00,
    32000, 320000,
    15, 999, 999, 5,
    '{"highlights": ["Up to 15 household members", "Unlimited accounts, envelopes, budgets & savings", "Up to 5 separate households with quick switcher", "Full multi-currency diaspora & remittance workflows", "All custody, approvals, reconciliation & audit tools", "Priority onboarding & support + early feature access"]}'::jsonb,
    false, 3, true
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  monthly_price_usd = EXCLUDED.monthly_price_usd,
  annual_price_usd = EXCLUDED.annual_price_usd,
  monthly_price_tzs = EXCLUDED.monthly_price_tzs,
  annual_price_tzs = EXCLUDED.annual_price_tzs,
  max_members = EXCLUDED.max_members,
  max_accounts = EXCLUDED.max_accounts,
  max_envelopes = EXCLUDED.max_envelopes,
  max_households = EXCLUDED.max_households,
  features = EXCLUDED.features,
  is_popular = EXCLUDED.is_popular,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;
