/**
 * Returns the canonical app origin for auth redirects (email confirmation,
 * password resets, and OAuth callbacks) so production never redirects to localhost.
 */
export function getClientAppOrigin(): string {
  if (typeof window === "undefined") {
    return (process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz").replace(/\/+$/, "");
  }
  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    return window.location.origin;
  }
  return (process.env.NEXT_PUBLIC_APP_URL || window.location.origin).replace(/\/+$/, "");
}
