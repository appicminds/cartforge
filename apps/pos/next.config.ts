import type { NextConfig } from "next";

/**
 * ShopsYard POS (docs/POS.md): the register app, an installable web app served at
 * /pos on the platform domain, next to the admin and the API (same origin, so the API
 * needs no CORS). Caddy routes /pos* here in production; the admin rewrites it in
 * development when POS_ORIGIN is set.
 */
const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  basePath: "/pos",
  transpilePackages: ["@cartforge/ui"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // The worker lives at /pos/sw.js but controls /pos itself (no trailing slash),
        // and must never be served stale or an update would never arrive.
        source: "/sw.js",
        headers: [
          { key: "Service-Worker-Allowed", value: "/pos" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default config;
