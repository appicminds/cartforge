/**
 * Content-Security-Policy for the pages the admin app itself serves (back
 * office, sign-in flows, marketing site). Storefront pages proxied through
 * this origin keep the storefront's own headers: themes embed third parties.
 *
 * Next.js inlines its bootstrap scripts, so script-src needs 'unsafe-inline'
 * without per-request nonces. The policy still blocks scripts from other
 * origins, plugins, <base> hijacking, foreign form posts, framing, and
 * fetch/XHR to anywhere but the API and the upload service.
 */
export function buildCsp({
  dev = false,
  storefrontUrl,
}: { dev?: boolean; storefrontUrl?: string } = {}): string {
  // Local stacks (and plain-http self-hosted installs) serve the storefront over http.
  const storefront = storefrontUrl ? [new URL(storefrontUrl).origin] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'unsafe-eval' only for React Refresh in `next dev`.
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    // Tailwind/React style attributes and Next's injected <style> tags.
    "style-src": ["'self'", "'unsafe-inline'"],
    // Product media lives on S3, Vercel Blob or a merchant CDN; previews use blob:/data:.
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "media-src": ["'self'", "blob:", "https:"],
    // next/font self-hosts the Google fonts.
    "font-src": ["'self'", "data:"],
    // Same-origin API; direct video uploads go to Vercel Blob's API.
    "connect-src": ["'self'", "https://vercel.com", ...(dev ? ["ws:", "wss:"] : [])],
    // Theme editor previews the store, which can be on any custom domain.
    "frame-src": [
      "'self'",
      "https:",
      "http://localhost:*",
      "http://*.localhost:*",
      ...storefront.filter((o) => o.startsWith("http:")),
    ],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${[...new Set(v)].join(" ")}`)
    .join("; ");
}

/** Top-level paths the admin app owns (see src/app). Everything else may be the storefront. */
export const ADMIN_OWNED_PATHS = [
  "admin",
  "login",
  "signup",
  "forgot-password",
  "reset-password",
  "invite",
  "verify-email",
  "legal",
  "marketing",
  "payments",
  "pricing",
  "run-your-business",
  "self-hosted",
  "sell-internationally",
  "sell-online",
  "store-builder",
];
