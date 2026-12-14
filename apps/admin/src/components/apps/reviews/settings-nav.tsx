"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@cartforge/ui";

const PAGES = [
  { href: "/admin/apps/reviews/settings", label: "Collecting" },
  { href: "/admin/apps/reviews/settings/branding", label: "Look" },
  { href: "/admin/apps/reviews/settings/emails", label: "Emails" },
  { href: "/admin/apps/reviews/settings/notifications", label: "Notifications" },
];

/** Settings → Collecting | Look | Emails | Notifications (docs/APPS.md §6.2). */
export function SettingsNav() {
  const path = usePathname();
  return (
    <nav
      aria-label="Settings pages"
      className="flex w-full gap-1 rounded-lg bg-surface-sunken p-1 sm:w-fit"
    >
      {PAGES.map((p) => (
        <Link
          key={p.href}
          href={p.href}
          aria-current={path === p.href ? "page" : undefined}
          className={cn(
            "flex-1 rounded-md px-4 py-1.5 text-center text-sm font-medium sm:flex-none",
            path === p.href ? "bg-surface text-fg shadow-card" : "text-fg-muted hover:text-fg",
          )}
        >
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
