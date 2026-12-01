"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Store } from "lucide-react";
import { cn, Select } from "@cartforge/ui";
import { SETTINGS_NAV } from "@/components/shell/nav";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";

/**
 * Settings area (Shopify-style): the store at the top, then the settings menu on the
 * left and the page on the right. On phones the menu is a select above the page.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { can, store } = useSession();
  const settings = useStoreSettings();
  const items = SETTINGS_NAV.filter((i) => !i.permission || can(i.permission));
  const current = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
        <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-sunken text-fg-muted"
          >
            <Store className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {settings.data?.name ?? store?.store_name ?? "Store"}
            </p>
            <p className="truncate text-xs text-fg-muted">{settings.data?.domain ?? " "}</p>
          </div>
        </div>
        <label className="lg:hidden">
          <span className="sr-only">Settings page</span>
          <Select value={current?.href ?? ""} onChange={(e) => router.push(e.target.value)}>
            {items.map((i) => (
              <option key={i.href} value={i.href}>
                {i.label}
              </option>
            ))}
          </Select>
        </label>
        <nav aria-label="Settings" className="hidden lg:block">
          <ul className="flex flex-col gap-0.5">
            {items.map((i) => {
              const Icon = i.icon;
              const on = i === current;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-3 rounded-md px-3 text-sm text-fg-muted transition-colors hover:bg-surface-sunken hover:text-fg",
                      on && "bg-surface-sunken font-medium text-fg",
                    )}
                  >
                    <Icon aria-hidden className="size-4 shrink-0" />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
