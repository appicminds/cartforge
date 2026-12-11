"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, XCircle } from "lucide-react";
import type { ImportJobView, ImportKind, ImportPreview } from "@cartforge/types";
import { Alert, Badge, Button, Dialog, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { ApiError } from "@/lib/api-client";
import { previewImport, startImport, stepImport } from "@/lib/imports";
import { useSession } from "@/lib/session";

const WORDS: Record<ImportKind, { one: string; many: string; key: string; title: string }> = {
  products: { one: "product", many: "products", key: "handle", title: "Import products" },
  customers: { one: "customer", many: "customers", key: "email", title: "Import customers" },
  inventory: {
    one: "stock count",
    many: "stock counts",
    key: "SKU or handle",
    title: "Import stock counts",
  },
  reviews: {
    one: "review",
    many: "reviews",
    key: "product, name and date",
    title: "Import reviews",
  },
};

const FORMAT: Record<ImportPreview["format"], string> = {
  shopify: "Shopify export",
  woocommerce: "WooCommerce export",
  shopsyard: "ShopsYard export",
  spreadsheet: "Spreadsheet",
  judgeme: "Judge.me export",
  loox: "Loox export",
  yotpo: "Yotpo export",
};

const INTRO: Partial<Record<ImportKind, string>> = {
  reviews:
    "Upload a CSV file. Exports from Judge.me, Shopify Product Reviews, Loox and Yotpo work as they are, and so do your own spreadsheets. Reviews keep their dates and are marked “Imported”.",
};

/** A small file showing the columns we understand, for people starting from scratch. */
const TEMPLATES: Record<ImportKind, string> = {
  products:
    "Handle,Title,Body (HTML),Vendor,Type,Tags,Status,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Variant SKU,Variant Price,Variant Compare At Price,Variant Inventory Qty,Image Src,Collection\n" +
    'black-abaya,Black Abaya,<p>Soft crepe.</p>,Your brand,Abaya,"new, black",active,Size,S,Length,52,BA-S-52,5500,6000,3,https://example.com/abaya.jpg,New in\n' +
    "black-abaya,,,,,,,,M,,52,BA-M-52,5500,6000,2,,\n",
  customers:
    "First Name,Last Name,Email,Phone,Accepts Email Marketing,Default Address Address1,Default Address City,Default Address Province Code,Default Address Country Code,Default Address Zip,Tags,Note\n" +
    "Ayesha,Khan,ayesha@example.com,+92 300 1234567,yes,12 Mall Road,Lahore,PB,PK,54000,vip,\n",
  inventory: "SKU,Handle,Option1 Value,Option2 Value,On hand\nBA-S-52,,,,5\n,black-abaya,M,52,2\n",
  reviews:
    "product_handle,rating,title,body,author_name,author_email,submitted_at,status,reply,photo_urls\n" +
    'black-abaya,5,Beautiful,"Soft fabric, true to size.",Ayesha K.,ayesha@example.com,2024-03-05,published,Thank you!,https://example.com/photo.jpg\n',
};

function downloadTemplate(kind: ImportKind) {
  const url = URL.createObjectURL(
    new Blob([String.fromCharCode(0xfeff), TEMPLATES[kind]], { type: "text/csv" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${kind}_template.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Issues({ list, total }: { list: ImportPreview["issues"]; total?: number }) {
  if (!list.length) return null;
  return (
    <details
      className="rounded-lg border border-border"
      open={list.some((i) => i.level === "error")}
    >
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
        {total ?? list.length} thing{(total ?? list.length) === 1 ? "" : "s"} to check
      </summary>
      <ul
        className="max-h-48 overflow-y-auto border-t border-border text-xs"
        aria-label="Problems found"
      >
        {list.map((i, k) => (
          <li key={k} className="flex gap-2 px-3 py-1.5">
            {i.level === "error" ? (
              <XCircle aria-label="Error" className="mt-0.5 size-3.5 shrink-0 text-danger" />
            ) : (
              <AlertTriangle
                aria-label="Warning"
                className="mt-0.5 size-3.5 shrink-0 text-warning"
              />
            )}
            <span>
              <span className="text-fg-muted">Row {i.row}: </span>
              {i.message}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * CSV import: choose a file → see what's in it (nothing saved yet) → import with
 * a progress bar → summary. Works with Shopify and WooCommerce exports as they are.
 */
export function ImportDialog({
  kind,
  open,
  onClose,
  onDone,
}: {
  kind: ImportKind;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const storeId = useSession().store?.store_id ?? "";
  const toast = useToast();
  const w = WORDS[kind];
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [update, setUpdate] = useState(kind === "inventory");
  const [job, setJob] = useState<ImportJobView | null>(null);

  const reset = () => {
    setPreview(null);
    setJob(null);
    setError(null);
    setBusy(false);
    setUpdate(kind === "inventory");
    if (input.current) input.current.value = "";
  };
  const close = () => {
    if (job?.status === "running") return; // keep going until it's finished
    if (job?.status === "done") onDone();
    reset();
    onClose();
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewImport(kind, file, storeId));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? (err.fields[0]?.message ?? err.message)
          : "Couldn't read this file.",
      );
      if (input.current) input.current.value = "";
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      let j = await startImport(preview.id, update, storeId);
      setJob(j);
      while (j.status === "running") {
        j = await stepImport(preview.id, storeId);
        setJob(j);
      }
      toast.success(`Import finished`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The import stopped. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const saving = preview ? preview.total - (update ? 0 : preview.existing) : 0;
  const pct = job ? Math.round((job.position / Math.max(1, job.total)) * 100) : 0;

  return (
    <Dialog
      open={open}
      onClose={close}
      title={w.title}
      description={
        preview
          ? undefined
          : (INTRO[kind] ??
            "Upload a CSV file. Exports from Shopify or WooCommerce work as they are, and so do your own spreadsheets.")
      }
      className="max-w-2xl"
      footer={
        job?.status === "done" ? (
          <Button onClick={close}>Done</Button>
        ) : job ? null : preview ? (
          <>
            <Button variant="secondary" onClick={reset} disabled={busy}>
              Choose another file
            </Button>
            <Button onClick={run} disabled={busy || saving === 0}>
              {saving === 0
                ? `Nothing to import`
                : `Import ${saving.toLocaleString()} ${saving === 1 ? w.one : w.many}`}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {error && (
          <Alert tone="danger" title="Couldn't import">
            {error}
          </Alert>
        )}

        {!preview && (
          <>
            <label
              className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border px-4 py-10 text-center hover:bg-surface-sunken"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void choose(e.dataTransfer.files[0]);
              }}
            >
              <FileUp aria-hidden className="size-6 text-fg-muted" />
              <span className="text-sm font-medium">
                {busy ? "Reading the file…" : "Choose a CSV file or drop it here"}
              </span>
              <span className="text-xs text-fg-muted">Up to 15 MB</span>
              <input
                ref={input}
                type="file"
                accept=".csv,text/csv,.txt"
                className="sr-only"
                aria-label="CSV file"
                disabled={busy}
                onChange={(e) => void choose(e.target.files?.[0])}
              />
            </label>
            <p className="text-xs text-fg-muted">
              Starting from scratch?{" "}
              <button
                type="button"
                className="text-primary underline underline-offset-2"
                onClick={() => downloadTemplate(kind)}
              >
                Download a sample file
              </button>
              .
            </p>
          </>
        )}

        {preview && !job && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone="info">{FORMAT[preview.format]}</Badge>
              <span className="truncate text-fg-muted">{preview.file_name}</span>
            </div>
            <ul className="grid gap-2 sm:grid-cols-3" aria-label="What's in the file">
              <li className="rounded-lg bg-surface-sunken p-3">
                <p className="text-lg font-semibold">{preview.total.toLocaleString()}</p>
                <p className="text-xs text-fg-muted">
                  {preview.total === 1 ? w.one : w.many} found
                </p>
              </li>
              <li className="rounded-lg bg-surface-sunken p-3">
                <p className="text-lg font-semibold">{preview.existing.toLocaleString()}</p>
                <p className="text-xs text-fg-muted">already in your store</p>
              </li>
              {kind === "products" && (
                <li className="rounded-lg bg-surface-sunken p-3">
                  <p className="text-lg font-semibold">{preview.variants.toLocaleString()}</p>
                  <p className="text-xs text-fg-muted">
                    variants · {preview.images.toLocaleString()} images
                  </p>
                </li>
              )}
            </ul>
            {preview.sample.length > 0 && (
              <ul
                className="divide-y divide-border rounded-lg border border-border text-sm"
                aria-label="First rows"
              >
                {preview.sample.map((s, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{s.title}</span>
                      <span className="block truncate text-xs text-fg-muted">{s.detail}</span>
                    </span>
                    {s.exists && <Badge tone="neutral">Already in store</Badge>}
                  </li>
                ))}
              </ul>
            )}
            <Issues
              list={preview.issues}
              total={preview.issue_counts.errors + preview.issue_counts.warnings}
            />
            <details className="rounded-lg border border-border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                Columns ({preview.columns.filter((c) => c.used_as).length} of{" "}
                {preview.columns.length} used)
              </summary>
              <ul className="max-h-48 overflow-y-auto border-t border-border text-xs">
                {preview.columns.map((c, i) => (
                  <li key={i} className="flex justify-between gap-3 px-3 py-1.5">
                    <span className="truncate">{c.header || "(no name)"}</span>
                    <span className={c.used_as ? "text-fg" : "text-fg-subtle"}>
                      {c.used_as ?? "Not used"}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
            {kind === "reviews" && preview.existing > 0 && (
              <p className="text-xs text-fg-muted">
                Reviews already in your store (same product, name, stars and date) are skipped.
              </p>
            )}
            {(kind === "products" || kind === "customers") && preview.existing > 0 && (
              <Toggle
                label={`Update ${w.many} that already exist`}
                description={`Matched by ${w.key}. Off: they're skipped and left as they are.`}
                checked={update}
                onChange={setUpdate}
              />
            )}
            {(kind === "products" || kind === "reviews") && preview.images > 0 && (
              <p className="text-xs text-fg-muted">
                {kind === "reviews" ? "Photos" : "Pictures"} are downloaded from their links, so
                large files take a few minutes.
              </p>
            )}
          </>
        )}

        {job && (
          <div className="flex flex-col gap-4" aria-live="polite">
            {job.status === "done" ? (
              <div className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 aria-hidden className="size-5 text-success" />
                Import finished
              </div>
            ) : (
              <div>
                <p className="mb-2 text-sm">
                  Importing… {job.position.toLocaleString()} of {job.total.toLocaleString()}. Keep
                  this window open.
                </p>
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                  aria-label="Import progress"
                  className="h-2 overflow-hidden rounded-full bg-surface-sunken"
                >
                  <div
                    className="h-full bg-primary transition-[width]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}
            <ul
              className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4"
              aria-label="Import results"
            >
              {(
                [
                  ["Added", job.created],
                  ["Updated", job.updated],
                  ["Skipped", job.skipped],
                  ["Failed", job.failed],
                ] as const
              ).map(([label, n]) => (
                <li key={label} className="rounded-lg bg-surface-sunken p-3">
                  <p className="text-lg font-semibold">{n.toLocaleString()}</p>
                  <p className="text-xs text-fg-muted">{label}</p>
                </li>
              ))}
            </ul>
            {job.status === "done" && <Issues list={job.issues} />}
          </div>
        )}
      </div>
    </Dialog>
  );
}
