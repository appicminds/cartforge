import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { ServiceWorker } from "@/components/service-worker";
import "./globals.css";

export const metadata: Metadata = {
  title: "ShopsYard POS",
  description: "Sell in your shop with ShopsYard.",
  manifest: "/pos/manifest.webmanifest",
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "/pos/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/pos/icons/icon-192.png", sizes: "192x192" }],
  },
  appleWebApp: { capable: true, title: "ShopsYard POS", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1f2937",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-bg text-fg antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
