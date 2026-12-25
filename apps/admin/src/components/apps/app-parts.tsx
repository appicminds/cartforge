"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Blocks, Mail, MoreHorizontal, Star, Store, Trash2, type LucideIcon } from "lucide-react";
import { PERMISSIONS, type AppKey, type StoreAppDetail } from "@cartforge/types";
import { cn, ConfirmDialog, Menu, useToast } from "@cartforge/ui";
import { useAppAction } from "@/lib/apps";
import { useSession } from "@/lib/session";

/** Each app's icon. Apps without one get the generic blocks icon. */
const APP_ICONS: Partial<Record<AppKey, LucideIcon>> = { reviews: Star, popups: Mail };

export function appIcon(key: string): LucideIcon {
  return APP_ICONS[key as AppKey] ?? Blocks;
}

/** The app's square icon tile, in the store's primary colour. */
export function AppIcon({ appKey, size = "md" }: { appKey: string; size?: "sm" | "md" | "lg" }) {
  const Icon = appIcon(appKey);
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary",
        size === "sm" && "size-8 [&_svg]:size-4",
        size === "md" && "size-10 [&_svg]:size-5",
        size === "lg" && "size-14 rounded-xl [&_svg]:size-7",
      )}
    >
      <Icon />
    </span>
  );
}

const dateFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" });
export const formatDay = (iso: string) => dateFmt.format(new Date(iso));

/**
 * Inside an installed app: a header bar with the app's name and its menu, then the
 * app's own tabs. Every app page sits in this frame, so apps feel part of the admin.
 */
export function AppFrame({ app, children }: { app: StoreAppDetail; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const action = useAppAction();
  const [confirm, setConfirm] = useState(false);
  const base = `/admin/apps/${app.key}`;
  const current =
    app.tabs.find((t) => path === `${base}/${t.key}` || path.startsWith(`${base}/${t.key}/`))
      ?.key ?? app.tabs[0]?.key;

  const uninstall = () =>
    action.mutate(
      { kind: "uninstall", key: app.key },
      {
        onSuccess: () => {
          setConfirm(false);
          toast.success(`${app.name} uninstalled`);
          router.push("/admin/apps");
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-card">
        <AppIcon appKey={app.key} size="sm" />
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-fg">{app.name}</h1>
        <Menu
          label={`${app.name} options`}
          trigger={<MoreHorizontal aria-hidden className="size-4" />}
          items={[
            {
              label: "View in App Store",
              icon: <Store aria-hidden />,
              onSelect: () => router.push(`/admin/apps/store/${app.key}`),
            },
            ...(can(PERMISSIONS.APPS_MANAGE)
              ? [
                  {
                    label: "Uninstall",
                    icon: <Trash2 aria-hidden />,
                    destructive: true,
                    onSelect: () => setConfirm(true),
                  },
                ]
              : []),
          ]}
        />
      </div>

      {app.tabs.length > 1 && (
        <nav aria-label={app.name} className="flex gap-6 overflow-x-auto border-b border-border">
          {app.tabs.map((t) => (
            <Link
              key={t.key}
              href={`${base}/${t.key}`}
              aria-current={t.key === current ? "page" : undefined}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 px-1 pb-2 text-sm font-medium",
                t.key === current
                  ? "border-primary text-fg"
                  : "border-transparent text-fg-muted hover:text-fg",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}

      {children}

      <ConfirmDialog
        open={confirm}
        title={`Uninstall ${app.name}?`}
        description={`${app.name} stops working in your store straight away. Its data and settings are kept for 30 days: install it again before then to carry on where you left off.`}
        confirmLabel="Uninstall"
        destructive
        pending={action.isPending}
        onConfirm={uninstall}
        onClose={() => setConfirm(false)}
      />
    </div>
  );
}
