import Link from "next/link";
import { VellumLogo } from "@/components/brand/vellum-brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { DemoSandbox } from "@/components/marketing/demo-sandbox";
import { getVisitorLocaleData } from "@/lib/marketing/visitor-locale";

export const dynamic = "force-dynamic";

export default async function DemoPage() {
  const sampleFolio = await getVisitorLocaleData();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="hover:opacity-85 transition-opacity">
            <VellumLogo compact />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/register">Start 14-Day Trial</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 sm:py-12">
        <DemoSandbox localCurrency={sampleFolio.localCurrency} />
      </main>
    </div>
  );
}
