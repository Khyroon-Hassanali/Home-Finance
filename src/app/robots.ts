import type { MetadataRoute } from "next";

const DISALLOWED_AGENTS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "Google-Extended",
  "CCBot",
  "PerplexityBot",
  "Bytespider",
  "Amazonbot",
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "Applebot-Extended",
  "cohere-ai",
  "Diffbot",
  "FacebookBot",
  "Omgilibot",
  "Timpibot",
  "YouBot",
  "Scrapy",
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "HTTrack",
  "SiteSucker",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      ...DISALLOWED_AGENTS.map((userAgent) => ({
        userAgent,
        disallow: "/",
      })),
      {
        userAgent: "*",
        disallow: "/",
      },
    ],
  };
}
