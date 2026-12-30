import { describe, expect, it } from "vitest";
import {
  evaluateRequestBotGuard,
  isBlockedBotUserAgent,
  isReconOrSourceProbePath,
} from "@/lib/security/bot-guard";

describe("Bot, AI crawler & source-probe guard", () => {
  it("blocks major AI crawlers on public and authenticated routes", () => {
    const aiAgents = [
      "Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.0; +https://openai.com/gptbot)",
      "Mozilla/5.0 (compatible; ClaudeBot/1.0; +https://www.anthropic.com/)",
      "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
      "Mozilla/5.0 (compatible; Google-Extended)",
      "CCBot/2.0 (https://commoncrawl.org/faq/)",
      "Mozilla/5.0 (compatible; Bytespider; https://zhanzhang.toutiao.com/)",
      "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
    ];
    for (const ua of aiAgents) {
      expect(isBlockedBotUserAgent(ua)).toBe(true);
      expect(evaluateRequestBotGuard("/", ua)).toEqual({
        blocked: true,
        reason: "bot_or_crawler",
      });
      expect(evaluateRequestBotGuard("/pricing", ua)).toEqual({
        blocked: true,
        reason: "bot_or_crawler",
      });
      expect(evaluateRequestBotGuard("/dashboard", ua)).toEqual({
        blocked: true,
        reason: "bot_or_crawler",
      });
    }
  });

  it("blocks scrapers, cloners, headless browsers, and empty user agents", () => {
    const scrapers = [
      "Mozilla/4.5 (compatible; HTTrack 3.0x; Windows 98)",
      "curl/8.5.0",
      "python-requests/2.31.0",
      "Scrapy/2.11.0 (+https://scrapy.org)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/124.0.0.0 Safari/537.36",
      "",
      null,
      "bot",
    ];
    for (const ua of scrapers) {
      expect(evaluateRequestBotGuard("/features", ua)).toEqual({
        blocked: true,
        reason: "bot_or_crawler",
      });
    }
  });

  it("blocks recon and source-map probe paths even with a normal browser UA", () => {
    const browserUa =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const probes = [
      "/.git/config",
      "/.env",
      "/.env.local",
      "/_next/static/chunks/main.js.map",
      "/supabase/migrations/0001_init.sql",
      "/package.json",
      "/next.config.ts",
      "/wp-login.php",
      "/backup.bak",
    ];
    for (const path of probes) {
      expect(isReconOrSourceProbePath(path)).toBe(true);
      expect(evaluateRequestBotGuard(path, browserUa)).toEqual({
        blocked: true,
        reason: "probe_path",
      });
    }
  });

  it("allows standard desktop and mobile browsers", () => {
    const browsers = [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0",
    ];
    for (const ua of browsers) {
      expect(evaluateRequestBotGuard("/", ua)).toEqual({ blocked: false });
      expect(evaluateRequestBotGuard("/dashboard", ua)).toEqual({ blocked: false });
    }
  });

  it("exempts robots.txt, webhooks, cron, bot quick-log, and health endpoints", () => {
    expect(evaluateRequestBotGuard("/robots.txt", "GPTBot/1.0")).toEqual({ blocked: false });
    expect(evaluateRequestBotGuard("/api/billing/webhook", "Stripe/1.0")).toEqual({
      blocked: false,
    });
    expect(evaluateRequestBotGuard("/api/billing/webhook/pesapal", "Pesapal/3.0")).toEqual({
      blocked: false,
    });
    expect(evaluateRequestBotGuard("/api/bot/quick-log", "curl/8.5.0")).toEqual({
      blocked: false,
    });
    expect(evaluateRequestBotGuard("/api/cron/reminders", "vercel-cron/1.0")).toEqual({
      blocked: false,
    });
    expect(evaluateRequestBotGuard("/api/health", "curl/8.5.0")).toEqual({ blocked: false });
  });
});
