# HearthLedger — Household User Guide

## Getting Started
1. **Register & Onboard**: Create your account and set up your household name, base currency (e.g. `TZS`, `USD`, `EUR`, `GBP`), budget start day, and expected salary day.
2. **Invite Household Members**: In **Settings → Members**, generate an invite code for partners or family members and choose their role (`Approver`, `Member`, or `Viewer`). Invitees enter the code on the **Join with Invite Code** tab during onboarding.

## Monthly Workflow
1. **Record Salary / Income (`/accounts`)**: Add your bank accounts and record incoming salary. Move the budgeted cash amount into the **Monthly Cash Pool**.
2. **Allocate Envelopes (`/envelopes`)**: Verify actual funds received and click **Allocate from Pool**. Use the *Early allocation* switch if salary arrived before the next month starts.
3. **Track Cash Custody (`/custody`)**: When taking physical cash from an envelope for shopping, start a **Spending Mission**. Cash custody is **not an expense** until purchases are recorded.
4. **Record Expenses (`/expenses`)**: Log real purchases against your envelope or active spending mission (optionally attach a receipt). If you accidentally pay for *Transport* using cash withdrawn from *Groceries*, HearthLedger automatically records the *Transport* expense **and** opens a reimbursement obligation back to *Groceries* without duplicating spending.
5. **Return Cash & Settle Reimbursements (`/custody`)**: Return unspent cash to its envelope (or Monthly Cash Pool) and settle pending reimbursements.
6. **Daily Cash Reconciliation (`/custody`)**: Count physical cash in hand and submit it against your ledger custody balance. Variances remain visible until explained or formally adjusted.
7. **Close Budget Period (`/envelopes`)**: At month end, preview unused monthly envelope balances returning to the Monthly Cash Pool while accumulation envelopes and savings remain untouched.

## Savings Withdrawals
Every withdrawal from a savings account requires approval from another authorized household member — **even owners cannot approve their own requests**. Once all required approvals are recorded, execute the approved withdrawal in a separate step to move the funds.

## Offline Use & App Lock
- On Android/iOS, install HearthLedger from your browser menu (**Add to Home Screen**).
- If offline, expenses are safely queued as **Pending Sync** and submitted automatically with idempotency protection when you reconnect and tap **Sync Now**.
- Enable a server-verified **App PIN** and optional **Biometric / Passkey** unlock under **Settings → Security**.
