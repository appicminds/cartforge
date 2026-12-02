"use client";

import type { ReactNode } from "react";
import { CloudOff, RefreshCw, Wifi } from "lucide-react";
import { Badge, Button } from "@cartforge/ui";
import { useRegister } from "@/lib/use-register";

/** Hours offline before the register warns that sales are piling up on the device. */
const WARN_OFFLINE_MS = 24 * 60 * 60_000;

/** Top bar: where and who, connection, and how many records wait to be sent. */
export function StatusBar({ actions }: { actions?: ReactNode }) {
  const { register, state } = useRegister();
  const boot = state.device?.bootstrap;
  const stale =
    state.pending > 0 &&
    state.last_sync !== null &&
    Date.now() - Date.parse(state.last_sync) > WARN_OFFLINE_MS;
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-3 py-2">
      <div className="min-w-0">
        <p className="truncate font-semibold">{boot ? boot.register.name : "ShopsYard POS"}</p>
        {boot && (
          <p className="truncate text-xs text-fg-muted">
            {boot.location.name}
            {state.staff && <> · {state.staff.name}</>}
          </p>
        )}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-1">
        <Badge tone={state.online ? "success" : "warning"} aria-live="polite">
          {state.online ? (
            <>
              <Wifi aria-hidden className="mr-1 inline size-3.5" /> Online
            </>
          ) : (
            <>
              <CloudOff aria-hidden className="mr-1 inline size-3.5" /> Offline
            </>
          )}
        </Badge>
        <Badge
          tone={state.pending ? (stale ? "danger" : "warning") : "neutral"}
          data-testid="pending"
        >
          {state.pending ? `${state.pending} waiting to sync` : "All synced"}
        </Badge>
        {boot && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Sync now"
            loading={state.syncing}
            onClick={() => void register.sync()}
          >
            <RefreshCw aria-hidden />
          </Button>
        )}
        {actions}
      </div>
      {state.restart_needed && (
        <p className="flex w-full flex-wrap items-center gap-2 text-xs text-fg-muted" role="status">
          Products and settings were refreshed from the admin. Restart the app between sales to
          finish updating.
          <Button size="sm" variant="secondary" onClick={() => register.restart()}>
            Restart now
          </Button>
        </p>
      )}
      {state.sync_error && (
        <p className="w-full text-xs text-danger" role="alert">
          {state.sync_error}
        </p>
      )}
    </header>
  );
}
