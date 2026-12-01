import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://localhost:4000";
/**
 * Optional: the storefront app's own URL. When set, this domain serves the
 * storefront for every path the admin doesn't own (single public URL), while
 * the website (/, /pricing, /legal), /admin, /login and /api stay here. "/" is
 * the storefront only during a store or theme preview. Read at build time.
 */
const STOREFRONT_ORIGIN = process.env.STOREFRONT_ORIGIN?.replace(/\/+$/, "");
/**
 * Optional: the POS register app's own URL (e.g. http://localhost:3200 in development).
 * When set, /pos is served from it here, as Caddy does in production. Read at build time.
 */
const POS_ORIGIN = process.env.POS_ORIGIN?.replace(/\/+$/, "");

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@cartforge/ui"],
  // Same-origin API: the browser only ever talks to the admin origin, so the
  // session cookie stays first-party and CSRF checks stay simple. In production
  // Caddy does this routing; the rewrite covers development and `next start`.
  async rewrites() {
    const api = [
      { source: "/api/v1/:path*", destination: `${API_URL}/api/v1/:path*` },
      { source: "/api/docs/:path*", destination: `${API_URL}/api/docs/:path*` },
      { source: "/api/docs", destination: `${API_URL}/api/docs` },
      ...(POS_ORIGIN
        ? [
            { source: "/pos", destination: `${POS_ORIGIN}/pos` },
            { source: "/pos/:path*", destination: `${POS_ORIGIN}/pos/:path*` },
          ]
        : []),
    ];
    if (!STOREFRONT_ORIGIN) return api;
    return {
      // "/" is the website, except while previewing a store or a theme (started
      // with ?store= / ?theme_preview=, then remembered in the storefront's cookies).
      beforeFiles: (
        [
          { type: "query", key: "store" },
          { type: "query", key: "theme_preview" },
          { type: "cookie", key: "cf_store_preview" },
          { type: "cookie", key: "cf_theme_preview" },
        ] as const
      ).map((has) => ({ source: "/", has: [has], destination: `${STOREFRONT_ORIGIN}/` })),
      afterFiles: api,
      // Anything the admin doesn't serve (products, collections, sitemap, the
      // storefront's /sf-static assets…) belongs to the storefront.
      fallback: [{ source: "/:path*", destination: `${STOREFRONT_ORIGIN}/:path*` }],
    };
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // Back office never appears in search results.
      { source: "/admin/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/admin", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/login", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default config;
