export const APP_VERSION = "2.60";

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  badge?: "Latest" | "Major";
  changes: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: "2.60",
    date: "2026-12-29",
    title: "Location-Aware Icons, Side-Business Platforms & Data Retention",
    badge: "Latest",
    changes: [
      "Added Crypto icons (BTC, ETH, USDT, USDC, BNB, SOL, XRP, ADA, DOGE, TON, TRX, POL, Hardware Wallet), respecting Super Admin hide_crypto setting.",
      "Added Muslim (Mosque, Ramadan/Eid, Zakat, Quran, Hajj, Qurbani), Christian (Cross, Church, Tithe, Bible, Christmas/Easter), and Jewish (Star of David, Menorah, Synagogue, Torah, Shabbat) icons.",
      "Added country-aware Local Bank and Local Mobile Money icons across TZ, KE, UG, RW, US, GB, CA, AE, SA, ZA, NG, GH, IN, PH, BR, EG, PK, BD, CN, DE, FR, NL, ES, and AU.",
      "Added 16 new household icons (Laundry, Garden, Security/CCTV, Solar, Helper/Nanny, Plumbing, AC/Heating, Kitchen, School Bus, Parking, Car Wash, Subscriptions, Wedding, Gold, Land, Storage).",
      "Added Payment Platform (Stripe, PayPal, Wise, Payoneer, Square, Revolut, Shopify, Pesapal, Flutterwave, Paystack, Selcom, Apple Pay, Google Pay) and Side Business account types.",
      "Added configurable Data Retention policy in Settings (3 Months, 6 Months default, 1 Year, 2 Years, 5 Years, or Permanent) with safe cleanup that always preserves immutable ledger balances.",
    ],
  },
  {
    version: "2.50",
    date: "2026-12-29",
    title: "Automated Bank Charges, Movable Dividers & Live Notifications",
    changes: [
      "Added automated monthly bank charge toggle, amount, and deduction day (1–31 with month-end clamping) on accounts.",
      "Added movable labeled/hairline dividers inside Customize Sidebar for both desktop and mobile navigation.",
      "Added per-role sidebar visibility controls (All Non-Admins, Approver, Member, Viewer) for Owners / Super Admins.",
      "Moved Ask Vellum AI from the top bar to a floating bottom-right chat button with extra scroll clearance.",
      "Enabled realtime notification bell updates, toast alerts, service worker auto-registration, and a Send Test Notification button.",
      "Refined UI polish with frosted header, subtle card shadows, thin scrollbars, and minimal motion respecting reduced-motion settings.",
      "Added App version (Ver. x.xx) and full interactive Changelog viewer in the avatar menu.",
    ],
  },
  {
    version: "2.40",
    date: "2026-12-29",
    title: "AI Assistant, Receipt OCR, Demo Sandbox & Bots",
    changes: [
      "Added AI Receipt Scanner inside Expense entry (supports Gemini & OpenAI vision APIs with honest setup status when unconfigured).",
      "Launched Ask Vellum household Q&A assistant backed by live RLS-scoped ledger data with optional LLM synthesis.",
      "Added a 4-step Guided Setup Checklist on the Dashboard that hides automatically once completed.",
      "Launched zero-signup Interactive Public Demo Sandbox (/demo) with localized currency, envelope allocation, splits, and debt simulator.",
      "Added Give 1 Month / Get 1 Month Household Referral Program with copy link, WhatsApp share, and code redemption.",
      "Added WhatsApp & Telegram Quick-Log Bot tokens and webhook supporting shorthand commands and pasted SMS alerts.",
    ],
  },
  {
    version: "2.30",
    date: "2026-12-29",
    title: "Debts Simulator, Wealth Analytics & Importer",
    changes: [
      "Added Debts, Loans & IOUs module (/debts) with Snowball vs. Avalanche payoff simulator.",
      "Added Net Worth History snapshots, 30/90-day Cash Flow Forecast, Financial Health Metrics (Savings Rate, Runway, Age of Money), and Monthly Wrapped.",
      "Added M-Pesa / Bank SMS and CSV Statement Importer with deduplication.",
      "Added Smart Categorization Rules and Credit Card Envelope Reserve workflow.",
      "Added Shared Household Planned Purchases / Wishlists panel on Envelopes.",
    ],
  },
  {
    version: "2.20",
    date: "2026-12-29",
    title: "Splits, Recurring Bills, Comments & Tags",
    changes: [
      "Added Split Transactions across multiple envelopes or direct accounts.",
      "Added Recurring Bills & Subscriptions calendar (/bills) with >2% price-hike alert notifications.",
      "Added Transaction Comments with @mentions in statements and timeline.",
      "Added Transaction Tags with chip filtering and total spend banners (separate from immutable ledger records).",
      "Added Smart Auto-Fill Allocation Templates (Fill Remaining, Essential First, Copy Last Month).",
    ],
  },
  {
    version: "2.10",
    date: "2026-12-29",
    title: "Allocation Revert, Icons & Direct Expenses",
    changes: [
      "Added envelope allocation revert and return-to-pool controls.",
      "Replaced generic author labels with real household member display names everywhere.",
      "Expanded envelope, account, expense, and income icons to 68 curated options with a searchable picker.",
      "Fixed period-aware Monthly Cash Pool shortfall calculations.",
      "Added opening/existing physical cash balance recording for accumulation envelopes.",
      "Added direct account expenses without requiring an envelope.",
    ],
  },
  {
    version: "2.00",
    date: "2026-12-29",
    title: "Custom Roles, Assets Portfolio & Workspace Upgrade",
    badge: "Major",
    changes: [
      "Added custom household roles with granular view/create/edit/delete permissions and member management actions.",
      "Added Assets Portfolio tracking (gold, silver, land, and custom assets) valued in base currency.",
      "Redesigned Dashboard with full-width swipeable envelope and spending breakdown cards linking to detailed reports.",
      "Added schedule fixer for editing accumulation/rent due dates cleanly.",
      "Added profile avatar uploads, date of birth, and automated birthday emails.",
      "Added granular notification category toggles and customizable/collapsible sidebar with mobile drawer navigation.",
    ],
  },
  {
    version: "1.80",
    date: "2026-12-28",
    title: "Payments, Grace Period & Transactional Emails",
    changes: [
      "Integrated Pesapal v3 checkout/IPN, Stripe Customer Portal, billing invoices, and 7-day grace period.",
      "Split transactional email senders between noreply@ and billing@ addresses with branded templates.",
      "Added household invite emails, one-click /invite/[token] join links, share actions, and onboarding auto-detect.",
    ],
  },
  {
    version: "1.60",
    date: "2026-12-28",
    title: "Security Hardening, Statements & Regional Accounts",
    changes: [
      "Hardened ledger RLS, CSP/HSTS headers, rate limiting, and secure receipt uploads.",
      "Added detailed clickable statements with edit/delete support across accounts, envelopes, income, custody, and savings.",
      "Added region-aware Mobile Money and Topup Card account types.",
      "Added Super Admin visibility controls and mandatory bank charge tracking toggle.",
      "Switched landing page default to light mode with visitor-localized sample currency and transparent pricing.",
    ],
  },
  {
    version: "1.40",
    date: "2026-12-28",
    title: "Vellum Rebrand, Live FX & Per-Household Licensing",
    changes: [
      "Rebranded to Vellum with brand identity kit, favicon, and public /features marketing website.",
      "Added modular checkbox onboarding for Envelopes, Category Budgets, Cash Custody, and more.",
      "Added private or shared side income streams protected by PostgreSQL RLS.",
      "Added declared foreign currencies and crypto catalog with AJAX search and live base-currency equivalents.",
      "Enforced per-household subscription licensing with 4-tier pricing and Custom Plan Calculator.",
      "Moved user profile menu to the top-right avatar dropdown and added the quick-add + button.",
    ],
  },
  {
    version: "1.20",
    date: "2026-12-28",
    title: "Commercial SaaS, OAuth & Themes",
    changes: [
      "Added 14-day free trial, subscription tracking, and Founder Unlimited access.",
      "Added email-first sign in with Google and Microsoft OAuth.",
      "Added 9 Vellum colour schemes with light, dark, and system theme customization.",
    ],
  },
  {
    version: "1.00",
    date: "2026-12-28",
    title: "Initial Vellum Foundation",
    badge: "Major",
    changes: [
      "Launched immutable double-entry PostgreSQL ledger engine with idempotency, row locking, and Row Level Security.",
      "Built bank accounts, multi-currency segregation, Monthly Cash Pool, and monthly/accumulation/flexible envelopes.",
      "Built Cash Custody & Spending Missions, wrong-envelope reimbursements, and peer money requests.",
      "Built dual-approval shared savings withdrawals with non-bypassable owner rules.",
      "Added analytics dashboard, audit timeline, 12 reports with CSV/Excel/PDF exports, PIN/WebAuthn lock, and installable PWA.",
    ],
  },
];
