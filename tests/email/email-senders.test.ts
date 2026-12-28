import { afterEach, describe, expect, it } from "vitest";
import {
  escapeHtml,
  getBillingFromEmail,
  getSystemFromEmail,
  renderVellumEmailShell,
} from "@/lib/email/resend";

const ORIGINAL_ENV = {
  SYSTEM_FROM_EMAIL: process.env.SYSTEM_FROM_EMAIL,
  INVITE_FROM_EMAIL: process.env.INVITE_FROM_EMAIL,
  BILLING_FROM_EMAIL: process.env.BILLING_FROM_EMAIL,
};

afterEach(() => {
  if (ORIGINAL_ENV.SYSTEM_FROM_EMAIL === undefined) delete process.env.SYSTEM_FROM_EMAIL;
  else process.env.SYSTEM_FROM_EMAIL = ORIGINAL_ENV.SYSTEM_FROM_EMAIL;

  if (ORIGINAL_ENV.INVITE_FROM_EMAIL === undefined) delete process.env.INVITE_FROM_EMAIL;
  else process.env.INVITE_FROM_EMAIL = ORIGINAL_ENV.INVITE_FROM_EMAIL;

  if (ORIGINAL_ENV.BILLING_FROM_EMAIL === undefined) delete process.env.BILLING_FROM_EMAIL;
  else process.env.BILLING_FROM_EMAIL = ORIGINAL_ENV.BILLING_FROM_EMAIL;
});

describe("Email sender configuration and templates", () => {
  it("defaults system/invite sender to noreply@vellum.brandsphere.co.tz and respects overrides", () => {
    delete process.env.SYSTEM_FROM_EMAIL;
    delete process.env.INVITE_FROM_EMAIL;
    expect(getSystemFromEmail()).toBe("Vellum <noreply@vellum.brandsphere.co.tz>");

    process.env.INVITE_FROM_EMAIL = "Vellum Invites <invites@example.com>";
    expect(getSystemFromEmail()).toBe("Vellum Invites <invites@example.com>");

    process.env.SYSTEM_FROM_EMAIL = "Vellum System <sys@example.com>";
    expect(getSystemFromEmail()).toBe("Vellum System <sys@example.com>");
  });

  it("defaults billing sender to billing@vellum.brandsphere.co.tz and respects override", () => {
    delete process.env.BILLING_FROM_EMAIL;
    expect(getBillingFromEmail()).toBe("Vellum Billing <billing@vellum.brandsphere.co.tz>");

    process.env.BILLING_FROM_EMAIL = "Billing <pay@example.com>";
    expect(getBillingFromEmail()).toBe("Billing <pay@example.com>");
  });

  it("escapes unsafe HTML characters cleanly", () => {
    expect(escapeHtml(`<script>alert("x"&'y')</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;&amp;&#39;y&#39;)&lt;/script&gt;"
    );
  });

  it("renders the branded Vellum email shell with escaped content and CTA", () => {
    const html = renderVellumEmailShell({
      eyebrow: "Billing & Invoices",
      heading: "Payment Confirmed",
      bodyHtml: `<p>Receipt for Family Plan</p>`,
      ctaLabel: "View Invoice",
      ctaUrl: "https://vellum.brandsphere.co.tz/settings?tab=billing",
      footerNote: "Keep this email for your records.",
    });
    expect(html).toContain("VELLUM");
    expect(html).toContain("Billing &amp; Invoices");
    expect(html).toContain("Payment Confirmed");
    expect(html).toContain("View Invoice");
    expect(html).toContain("https://vellum.brandsphere.co.tz/settings?tab=billing");
    expect(html).toContain("Keep this email for your records.");
  });
});
