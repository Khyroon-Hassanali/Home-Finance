import {
  escapeHtml,
  getBillingFromEmail,
  getBillingReplyTo,
  renderVellumEmailShell,
  sendResendEmail,
} from "@/lib/email/resend";

function summaryRowsHtml(rows: Array<{ label: string; value: string }>): string {
  const items = rows
    .map(
      (r) => `<tr>
        <td style="padding:8px 0;font-size:13px;color:#7A6E65;border-bottom:1px solid #F0EAE1;">${escapeHtml(r.label)}</td>
        <td style="padding:8px 0;font-size:13px;font-weight:600;color:#1E1713;text-align:right;border-bottom:1px solid #F0EAE1;">${escapeHtml(r.value)}</td>
      </tr>`
    )
    .join("");
  return `<div style="padding:12px 16px;background-color:#FCFAF6;border:1px solid #E8E0D5;border-radius:10px;margin:16px 0;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">${items}</table>
  </div>`;
}

export async function sendInvoiceRequestEmail(params: {
  to: string | string[];
  householdName: string;
  planLabel: string;
  billingInterval: string;
  amountFormatted: string;
  paymentMethodLabel: string;
  referenceId: string;
  appOrigin: string;
  customSummary?: string;
}) {
  const rows = [
    { label: "Household", value: params.householdName },
    { label: "Plan", value: params.customSummary ? `${params.planLabel} (${params.customSummary})` : params.planLabel },
    { label: "Billing cycle", value: params.billingInterval === "annual" ? "Annual" : "Monthly" },
    { label: "Amount due", value: params.amountFormatted },
    { label: "Payment method", value: params.paymentMethodLabel },
    { label: "Reference ID", value: params.referenceId.slice(0, 8).toUpperCase() },
  ];

  const billingUrl = `${params.appOrigin.replace(/\/+$/, "")}/settings?tab=billing`;
  const subject = `Vellum Invoice & Upgrade Request — ${params.householdName}`;
  const html = renderVellumEmailShell({
    eyebrow: "Billing & Invoices",
    heading: "Upgrade Request Received",
    bodyHtml: `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#4A4038;">
      We received your subscription upgrade request for <strong>${escapeHtml(params.householdName)}</strong>. Our team will follow up with payment instructions to activate your plan.
    </p>${summaryRowsHtml(rows)}`,
    ctaLabel: "View Billing & Plan",
    ctaUrl: billingUrl,
    footerNote:
      "Your household ledger and history remain safe while your upgrade is processed.",
  });

  const text = [
    `Upgrade Request Received — ${params.householdName}`,
    ``,
    ...rows.map((r) => `${r.label}: ${r.value}`),
    ``,
    `View Billing & Plan: ${billingUrl}`,
  ].join("\n");

  return sendResendEmail({
    from: getBillingFromEmail(),
    replyTo: getBillingReplyTo(),
    to: params.to,
    subject,
    html,
    text,
  });
}

export async function sendPaymentReceiptEmail(params: {
  to: string | string[];
  householdName: string;
  planLabel: string;
  billingInterval: string;
  amountFormatted: string;
  invoiceUrl?: string | null;
  appOrigin: string;
  isRenewal?: boolean;
}) {
  const billingUrl = `${params.appOrigin.replace(/\/+$/, "")}/settings?tab=billing`;
  const ctaUrl = params.invoiceUrl || billingUrl;
  const ctaLabel = params.invoiceUrl ? "View Invoice" : "Open Billing & Plan";
  const isRenewal = Boolean(params.isRenewal);

  const rows = [
    { label: "Household", value: params.householdName },
    { label: "Plan", value: params.planLabel },
    { label: "Billing cycle", value: params.billingInterval === "annual" ? "Annual" : "Monthly" },
    { label: "Amount paid", value: params.amountFormatted },
    { label: "Status", value: "Paid" },
  ];

  const subject = isRenewal
    ? `Vellum Renewal Receipt — ${params.householdName}`
    : `Payment Confirmed — Welcome to Vellum ${params.planLabel}`;

  const html = renderVellumEmailShell({
    eyebrow: isRenewal ? "Renewal Receipt" : "Payment Receipt",
    heading: isRenewal ? "Subscription Renewed" : "Payment Confirmed",
    bodyHtml: `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#4A4038;">
      Thank you! Your ${isRenewal ? "renewal " : ""}payment for <strong>${escapeHtml(params.householdName)}</strong> has been received and your subscription is active.
    </p>${summaryRowsHtml(rows)}`,
    ctaLabel,
    ctaUrl,
    footerNote: "Keep this email as your receipt for household financial records.",
  });

  const text = [
    `${isRenewal ? "Subscription Renewed" : "Payment Confirmed"} — ${params.householdName}`,
    ``,
    ...rows.map((r) => `${r.label}: ${r.value}`),
    ``,
    `${ctaLabel}: ${ctaUrl}`,
  ].join("\n");

  return sendResendEmail({
    from: getBillingFromEmail(),
    replyTo: getBillingReplyTo(),
    to: params.to,
    subject,
    html,
    text,
  });
}

export async function sendPaymentFailedEmail(params: {
  to: string | string[];
  householdName: string;
  amountFormatted?: string | null;
  invoiceUrl?: string | null;
  graceDaysLeft?: number | null;
  appOrigin: string;
}) {
  const billingUrl = `${params.appOrigin.replace(/\/+$/, "")}/settings?tab=billing`;
  const ctaUrl = params.invoiceUrl || billingUrl;

  const graceNote =
    typeof params.graceDaysLeft === "number"
      ? params.graceDaysLeft === 0
        ? "Today is the final day of your 7-day grace period before your workspace moves to read-only mode."
        : `Your workspace remains active for ${params.graceDaysLeft} more ${params.graceDaysLeft === 1 ? "day" : "days"} during your 7-day grace period before moving to read-only mode.`
      : "Your workspace has a 7-day grace period to update your payment method before moving to read-only mode.";

  const rows = [
    { label: "Household", value: params.householdName },
    ...(params.amountFormatted ? [{ label: "Amount due", value: params.amountFormatted }] : []),
    ...(typeof params.graceDaysLeft === "number"
      ? [{ label: "Grace period left", value: `${params.graceDaysLeft} day${params.graceDaysLeft === 1 ? "" : "s"}` }]
      : []),
    { label: "Status", value: "Past Due" },
  ];

  const subject = `Action Required: Payment failed for ${params.householdName} on Vellum`;
  const html = renderVellumEmailShell({
    eyebrow: "Payment Alert",
    heading: "We Couldn't Process Your Payment",
    bodyHtml: `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#4A4038;">
      Your latest subscription payment for <strong>${escapeHtml(params.householdName)}</strong> failed. ${escapeHtml(graceNote)}
    </p>${summaryRowsHtml(rows)}`,
    ctaLabel: params.invoiceUrl ? "Pay Invoice" : "Update Payment Method",
    ctaUrl,
    footerNote:
      "Your household financial data and transaction history are completely safe and will not be deleted.",
  });

  const text = [
    `Action Required: Payment failed for ${params.householdName} on Vellum`,
    ``,
    `Your latest subscription payment could not be processed.`,
    graceNote,
    ...rows.map((r) => `${r.label}: ${r.value}`),
    ``,
    `Resolve payment here: ${ctaUrl}`,
    `Your household financial data remains completely safe.`,
  ].join("\n");

  return sendResendEmail({
    from: getBillingFromEmail(),
    replyTo: getBillingReplyTo(),
    to: params.to,
    subject,
    html,
    text,
  });
}

export async function sendFounderUpgradeAlertEmail(params: {
  to: string;
  householdName: string;
  customerEmail: string;
  planLabel: string;
  billingInterval: string;
  amountFormatted: string;
  paymentMethodLabel: string;
  referenceId: string;
  notes?: string | null;
  customSummary?: string;
  appOrigin: string;
}) {
  const billingUrl = `${params.appOrigin.replace(/\/+$/, "")}/settings?tab=billing`;
  const rows = [
    { label: "Household", value: params.householdName },
    { label: "Customer", value: params.customerEmail },
    { label: "Plan", value: params.customSummary ? `${params.planLabel} (${params.customSummary})` : params.planLabel },
    { label: "Cycle", value: params.billingInterval === "annual" ? "Annual" : "Monthly" },
    { label: "Quoted amount", value: params.amountFormatted },
    { label: "Method", value: params.paymentMethodLabel },
    { label: "Reference", value: params.referenceId.slice(0, 8).toUpperCase() },
    ...(params.notes ? [{ label: "Notes", value: params.notes }] : []),
  ];

  const subject = `New Upgrade Request: ${params.householdName} (${params.amountFormatted})`;
  const html = renderVellumEmailShell({
    eyebrow: "Founder Billing Alert",
    heading: "Manual Upgrade Request Submitted",
    bodyHtml: `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#4A4038;">
      <strong>${escapeHtml(params.householdName)}</strong> submitted a ${escapeHtml(params.paymentMethodLabel)} upgrade request. Once payment is received, click <strong>Activate</strong> in Billing &amp; Plan to turn on their subscription and email their receipt.
    </p>${summaryRowsHtml(rows)}`,
    ctaLabel: "Review in Founder Queue",
    ctaUrl: billingUrl,
    footerNote: "Sent automatically by Vellum Billing Ops.",
  });

  const text = [
    `New Upgrade Request: ${params.householdName}`,
    ``,
    ...rows.map((r) => `${r.label}: ${r.value}`),
    ``,
    `Review in Billing & Plan: ${billingUrl}`,
  ].join("\n");

  return sendResendEmail({
    from: getBillingFromEmail(),
    replyTo: params.customerEmail || getBillingReplyTo(),
    to: params.to,
    subject,
    html,
    text,
  });
}

export async function sendRenewalReminderEmail(params: {
  to: string | string[];
  householdName: string;
  kind: "trial_ending" | "subscription_renewal";
  daysLeft: number;
  targetDate: string;
  planLabel?: string;
  appOrigin: string;
}) {
  const billingUrl = `${params.appOrigin.replace(/\/+$/, "")}/settings?tab=billing`;
  const dayText =
    params.daysLeft === 0
      ? "today"
      : `in ${params.daysLeft} ${params.daysLeft === 1 ? "day" : "days"}`;
  const formattedDate = new Date(params.targetDate).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const isTrial = params.kind === "trial_ending";
  const subject = isTrial
    ? `Your Vellum free trial ends ${dayText}`
    : `Your Vellum ${params.planLabel ?? "subscription"} plan renews ${dayText}`;

  const heading = isTrial
    ? `Your free trial ends ${dayText}`
    : `Upcoming subscription renewal`;

  const bodyText = isTrial
    ? `Your 14-day free trial for ${params.householdName} ends on ${formattedDate}. Choose a monthly or annual plan to keep full access and member invitations active.`
    : `Your ${params.planLabel ?? "Vellum"} subscription for ${params.householdName} is scheduled to renew ${dayText} on ${formattedDate}.`;

  const rows = [
    { label: "Household", value: params.householdName },
    ...(params.planLabel ? [{ label: "Plan", value: params.planLabel }] : []),
    { label: isTrial ? "Trial ends" : "Renewal date", value: formattedDate },
  ];

  const html = renderVellumEmailShell({
    eyebrow: isTrial ? "Trial Reminder" : "Renewal Reminder",
    heading,
    bodyHtml: `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#4A4038;">
      ${escapeHtml(bodyText)}
    </p>${summaryRowsHtml(rows)}`,
    ctaLabel: isTrial ? "Choose a Plan" : "Manage Billing",
    ctaUrl: billingUrl,
    footerNote:
      "You can review or change your household plan anytime under Settings → Billing & Plan.",
  });

  const text = [
    heading,
    ``,
    bodyText,
    ``,
    `${isTrial ? "Choose a Plan" : "Manage Billing"}: ${billingUrl}`,
  ].join("\n");

  return sendResendEmail({
    from: getBillingFromEmail(),
    replyTo: getBillingReplyTo(),
    to: params.to,
    subject,
    html,
    text,
  });
}
