import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Footer } from "@/components/site/footer";
import { Header } from "@/components/site/header";
import { SITE_URL } from "@/lib/site/site";
import "./site.css";

// The fonts ship with the app (SIL Open Font License, see ./fonts), so a build never has to
// download them from Google Fonts: that download failed CI builds.
const display = localFont({
  src: "./fonts/bricolage-grotesque-latin-wght.woff2",
  weight: "200 800",
  variable: "--font-bricolage",
  display: "swap",
});
const sans = localFont({
  src: "./fonts/inter-latin-wght.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "ShopsYard: the commerce platform you own",
    template: "%s · ShopsYard",
  },
  description:
    "A complete commerce platform: storefront, checkout, payments and orders. Run it in our cloud by subscription, or on your own server with a one-time license.",
  applicationName: "ShopsYard",
  openGraph: { type: "website", siteName: "ShopsYard", url: "/" },
  twitter: { card: "summary_large_image" },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = { themeColor: "#111214" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-paper focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        <Header />
        <main id="main">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
