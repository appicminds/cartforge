"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Select } from "@cartforge/ui";
import { useSettingsNav } from "@/components/shell/sidebar";

/**
 * Settings area. On desktop the settings menu is a panel beside the icon sidebar
 * (see SettingsSidebar); on phones it's a select above the page.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { items, current } = useSettingsNav();
  return (
    <div className="flex flex-col gap-4">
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
      {children}
    </div>
  );
}
