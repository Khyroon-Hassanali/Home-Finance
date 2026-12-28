import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/layout/theme-provider";
import "./globals.css";

const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var s=localStorage.getItem('hl_color_scheme');var r=localStorage.getItem('hl_ui_radius');var den=localStorage.getItem('hl_ui_density');if(s)d.dataset.colorScheme=s;if(r)d.dataset.radius=r;if(den)d.dataset.density=den;}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "HearthLedger — Household Finance",
    template: "%s | HearthLedger",
  },
  description:
    "Double-entry household budgeting, physical cash envelopes, cash custody tracking, multi-currency accounts, and dual-approval savings.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "HearthLedger",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#0f766e" },
    { media: "(prefers-color-scheme: dark)", color: "#090e17" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-color-scheme="emerald" data-radius="default" data-density="comfortable" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster richColors position="top-right" closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
