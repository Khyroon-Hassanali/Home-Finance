import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { evaluateRequestBotGuard } from "@/lib/security/bot-guard";

const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/reset-password",
  "/auth/callback",
  "/invite",
  "/features",
  "/pricing",
  "/demo",
  "/terms",
  "/privacy",
  "/robots.txt",
  "/api/health",
  "/api/fx/live",
  "/api/billing/webhook",
  "/api/bot/quick-log",
];

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  const botCheck = evaluateRequestBotGuard(pathname, request.headers.get("user-agent"));
  if (botCheck.blocked) {
    return new NextResponse("Access denied.", {
      status: 403,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet, noai, noimageai",
        "Cache-Control": "no-store",
      },
    });
  }

  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const isPublic =
    pathname === "/" ||
    PUBLIC_PATHS.some((prefix) => pathname.startsWith(prefix)) ||
    pathname.startsWith("/manifest") ||
    pathname.startsWith("/icons") ||
    pathname === "/sw.js";

  // Fail closed for protected routes when Supabase env vars are absent
  if (!url || !anonKey) {
    if (!isPublic) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.searchParams.set("setup", "missing-env");
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (!isPublic) {
    supabaseResponse.headers.set("Cache-Control", "private, no-store, max-age=0");
  }

  return supabaseResponse;
}
