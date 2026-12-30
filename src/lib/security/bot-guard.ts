export const BOT_GUARD_EXEMPT_PREFIXES = [
  "/robots.txt",
  "/api/cron/",
  "/api/billing/webhook",
  "/api/bot/quick-log",
  "/api/health",
] as const;

const RECON_PATH_PREFIXES = [
  "/.git",
  "/.env",
  "/.htaccess",
  "/wp-admin",
  "/wp-login",
  "/wp-content",
  "/phpinfo",
  "/xmlrpc.php",
  "/package.json",
  "/tsconfig.json",
  "/next.config",
  "/supabase/",
] as const;

const RECON_PATH_EXTENSIONS = [".map", ".sql", ".bak", ".old", ".swp"] as const;

const BLOCKED_BOT_UA_REGEX =
  /(gptbot|chatgpt-user|oai-searchbot|claudebot|claude-web|anthropic-ai|google-extended|ccbot|perplexitybot|bytespider|amazonbot|meta-externalagent|meta-externalfetcher|applebot|cohere-ai|diffbot|omgilibot|timpibot|youbot|scrapy|httrack|webcopier|sitesucker|wget|curl\/|python-requests|python-httpx|aiohttp|go-http-client|libwww-perl|java\/|axios\/|node-fetch|undici|headlesschrome|phantomjs|selenium|playwright|puppeteer|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|yandexbot|baiduspider|sogou|seznambot|googlebot|bingbot|duckduckbot|slurp|sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|wpscan|nuclei)/i;

export function isReconOrSourceProbePath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (RECON_PATH_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return true;
  }
  return RECON_PATH_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isBlockedBotUserAgent(userAgent: string | null): boolean {
  if (!userAgent || userAgent.trim().length < 6) {
    return true;
  }
  return BLOCKED_BOT_UA_REGEX.test(userAgent);
}

export function evaluateRequestBotGuard(
  pathname: string,
  userAgent: string | null
): { blocked: boolean; reason?: "probe_path" | "bot_or_crawler" } {
  // Always reject source/config/recon probes regardless of path exemption or UA
  if (isReconOrSourceProbePath(pathname)) {
    return { blocked: true, reason: "probe_path" };
  }

  // Allow explicitly exempt machine-to-machine endpoints and robots.txt
  if (BOT_GUARD_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return { blocked: false };
  }

  if (isBlockedBotUserAgent(userAgent)) {
    return { blocked: true, reason: "bot_or_crawler" };
  }

  return { blocked: false };
}
