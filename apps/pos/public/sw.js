/*
 * ShopsYard POS service worker (docs/POS.md §4): the register opens and runs without a
 * connection. The app shell and its hashed assets are cached; API calls are never cached
 * (sales go through the register's own outbox instead).
 */
const VERSION = "pos-shell-v2";
const PAGES = ["/pos", "/pos/display"];
const SHELL = [
  ...PAGES,
  "/pos/manifest.webmanifest",
  "/pos/icon.svg",
  "/pos/icons/icon-192.png",
  "/pos/icons/icon-512.png",
];

/** Hashed scripts and styles the shell page references, so it renders offline at once. */
async function assetsOf(html) {
  const found = new Set();
  for (const m of html.matchAll(/\/pos\/_next\/static\/[^"'\s)\\]+/g)) found.add(m[0]);
  return [...found];
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await cache.addAll(SHELL);
      const page = await cache.match("/pos");
      if (page) {
        const assets = await assetsOf(await page.clone().text());
        await Promise.all(assets.map((a) => cache.add(a).catch(() => undefined)));
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname !== "/pos" && !url.pathname.startsWith("/pos/")) return;

  // Hashed build files never change: cache first.
  if (url.pathname.startsWith("/pos/_next/static/")) {
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // Pages: the network when there is one (fresh app), else the cached register.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        try {
          const res = await fetch(req);
          if (res.ok && PAGES.includes(url.pathname)) await cache.put(url.pathname, res.clone());
          return res;
        } catch {
          return (await cache.match(req, { ignoreSearch: true })) ?? (await cache.match("/pos"));
        }
      })(),
    );
    return;
  }

  // Everything else under /pos (icons, manifest, data the app router prefetches):
  // answer from the cache straight away and refresh it in the background.
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(req);
      const refresh = fetch(req)
        .then(async (res) => {
          if (res.ok && !url.searchParams.has("_rsc")) await cache.put(req, res.clone());
          return res;
        })
        .catch(() => undefined);
      if (hit) {
        event.waitUntil(refresh);
        return hit;
      }
      return (await refresh) ?? new Response("", { status: 504, statusText: "Offline" });
    }),
  );
});
