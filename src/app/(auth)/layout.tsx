import Link from "next/link";
import { VellumLogo } from "@/components/brand/vellum-brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="flex h-16 items-center justify-between px-6 border-b border-border/70 bg-card/60 backdrop-blur">
        <Link href="/?home=1" className="hover:opacity-85 transition-opacity">
          <VellumLogo subtitle="The private ledger for your home" />
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-xl">{children}</div>
      </main>
    </div>
  );
}
