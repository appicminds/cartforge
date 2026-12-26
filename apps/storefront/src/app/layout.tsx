import type { Metadata, Viewport } from "next";
import { defaultTheme, themeCss } from "@cartforge/theme-engine";
import { cookies, headers } from "next/headers";
import { COMING_SOON_HEADER, NO_STORE_HEADER, PREVIEW_HEADER } from "@/lib/site-headers";
import { CheckoutHeader } from "@/components/checkout/checkout-header";
import { HeaderSwitch, StoreChromeOnly } from "@/components/site-chrome";
import { PreviewBar } from "@/components/preview-bar";
import { EditorBridge } from "@/components/theme/editor-bridge";
import { GroupSections } from "@/components/theme/render";
import { CART_COUNT_COOKIE } from "@/lib/commerce";
import { storefront } from "@/lib/api";
import { site } from "@/lib/config";
import { checkoutTrust, getTheme } from "@/lib/theme";
import { CartDrawer } from "@/components/cart-drawer";
import { reviewStyleCss } from "@/lib/review-style";
import { SignupForms } from "@/components/popups/popups";
import { WishlistProvider } from "@/components/wishlist/wishlist";
import { loadWishlistState } from "@/app/actions/wishlist";
import "./globals.css";

/**
 * Pages render per request; the API data they read is served from Next's data
 * cache under the "catalog" tag, which the API purges on every catalog write.
 * This keeps builds independent of the API and output fresh after edits.
 */
export const dynamic = "force-dynamic";

/** Hosts that belong to no store get a bare page: no store data is loaded at all. */
async function noStore(): Promise<boolean> {
  return (await headers()).get(NO_STORE_HEADER) === "1";
}

/** A store without a domain, previewed on the shared address (`/?store=<handle>`). */
async function previewing(): Promise<boolean> {
  return (await headers()).get(PREVIEW_HEADER) === "1";
}

export async function generateMetadata(): Promise<Metadata> {
  if (await noStore()) return { title: "Store not found", robots: { index: false, follow: false } };
  const [store, { siteUrl }, preview, theme] = await Promise.all([
    storefront.store(),
    site(),
    previewing(),
    getTheme(),
  ]);
  const fav = theme.images[String(theme.data.settings.favicon ?? "")];
  const set = theme.data.settings;
  const homeDescription =
    typeof set.seo_home_description === "string" ? set.seo_home_description.trim() : "";
  const verification =
    typeof set.google_site_verification === "string"
      ? // People often paste the whole tag; keep only the code.
        (
          set.google_site_verification.match(/content=["']([^"']+)["']/)?.[1] ??
          set.google_site_verification
        ).trim()
      : "";
  return {
    ...((preview || theme.preview) && { robots: { index: false, follow: false } }),
    ...(fav && { icons: { icon: fav.medium_url ?? fav.url } }),
    metadataBase: new URL(siteUrl),
    title: { default: store.name, template: `%s | ${store.name}` },
    description: homeDescription || `Shop ${store.name} online.`,
    ...(verification && { verification: { google: verification } }),
    openGraph: { siteName: store.name, type: "website" },
    formatDetection: { telephone: false },
  };
}

export async function generateViewport(): Promise<Viewport> {
  if (await noStore()) return { themeColor: "#ffffff" };
  return { themeColor: (await getTheme()).data.color_schemes[0]!.background };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  if (await noStore()) {
    return (
      <html lang="en">
        <head>
          <style dangerouslySetInnerHTML={{ __html: themeCss(defaultTheme()) }} />
        </head>
        <body>
          <main id="main">{children}</main>
        </body>
      </html>
    );
  }
  const [store, jar, preview, theme, wishlist] = await Promise.all([
    storefront.store(),
    cookies(),
    previewing(),
    getTheme(),
    loadWishlistState(),
  ]);
  const cartCount = Math.max(0, Number.parseInt(jar.get(CART_COUNT_COOKIE)?.value ?? "0", 10) || 0);
  const h = await headers();
  const comingSoon = h.get(COMING_SOON_HEADER);
  const themeHead = (
    <head>
      {/* Validated, enum/hex-only values (see @cartforge/theme-engine). */}
      <style dangerouslySetInnerHTML={{ __html: theme.css + reviewStyleCss(store) }} />
      {theme.fontsUrl && (
        <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
          <link rel="stylesheet" href={theme.fontsUrl} />
        </>
      )}
    </head>
  );
  // Coming-soon mode: the page stands alone, without the store's header and footer.
  if (comingSoon === "closed")
    return (
      <html lang={store.locale}>
        {themeHead}
        <body>
          {theme.preview && <EditorBridge />}
          <main id="main">{children}</main>
        </body>
      </html>
    );
  return (
    <html lang={store.locale}>
      <head>
        {/* Validated, enum/hex-only values (see @cartforge/theme-engine). */}
        <style dangerouslySetInnerHTML={{ __html: theme.css + reviewStyleCss(store) }} />
        {theme.fontsUrl && (
          <>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
            <link rel="stylesheet" href={theme.fontsUrl} />
          </>
        )}
      </head>
      <body className="flex min-h-screen flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-bg focus:px-4 focus:py-2 focus:shadow"
        >
          Skip to content
        </a>
        {preview && <PreviewBar storeName={store.name} />}
        {comingSoon === "pass" && (
          <div
            className="bg-ink px-4 py-2 text-center text-xs text-bg"
            data-testid="coming-soon-bar"
          >
            Coming-soon mode is on: shoppers see the{" "}
            <a href="/coming-soon" className="underline underline-offset-2">
              coming-soon page
            </a>
            . You can see the store because you have a pass.
          </div>
        )}
        {theme.preview && <EditorBridge />}
        <WishlistProvider state={wishlist}>
          <StoreChromeOnly>
            <SignupForms lang={store.locale.split("-")[0]!.toLowerCase()} storeName={store.name} />
          </StoreChromeOnly>
          <HeaderSwitch
            store={<GroupSections group="header" cartCount={cartCount} />}
            checkout={<CheckoutHeader variant="checkout" />}
            order={<CheckoutHeader variant="order" />}
          />
          <main id="main" className="flex-1">
            {children}
          </main>
          <StoreChromeOnly>
            <div id="sfp-footer-slot" />
            <GroupSections group="footer" />
            {theme.data.settings.cart_type === "drawer" && (
              <CartDrawer locale={store.locale} trust={checkoutTrust(theme)} />
            )}
          </StoreChromeOnly>
        </WishlistProvider>
      </body>
    </html>
  );
}
