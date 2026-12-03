"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import type { ImportKind } from "@cartforge/types";
import { Button } from "@cartforge/ui";
import { ImportDialog } from "./import-dialog";

/** "Import" button that opens the CSV import dialog; `onDone` refreshes the list. */
export function ImportButton({ kind, onDone }: { kind: ImportKind; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Upload aria-hidden /> Import
      </Button>
      <ImportDialog kind={kind} open={open} onClose={() => setOpen(false)} onDone={onDone} />
    </>
  );
}
