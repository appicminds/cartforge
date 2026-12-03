"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button, useToast } from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { downloadExport } from "@/lib/imports";
import { useSession } from "@/lib/session";

/** Downloads a CSV export (Shopify layout). */
export function ExportButton({
  path,
  query,
  label = "Export",
}: {
  path: string;
  query?: Record<string, string | undefined>;
  label?: string;
}) {
  const storeId = useSession().store?.store_id ?? "";
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadExport(path, storeId, query);
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : "Couldn't export.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Download aria-hidden /> {busy ? "Exporting…" : label}
    </Button>
  );
}
