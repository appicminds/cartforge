/** CSV import and export (Products, Customers, Inventory; Orders export only). */
export type ImportKind = "products" | "customers" | "inventory";
export type ImportFormat = "shopify" | "woocommerce" | "shopsyard" | "spreadsheet";

export interface ImportIssueView {
  /** Spreadsheet row (the header is row 1). */
  row: number;
  level: "error" | "warning";
  message: string;
}

/** What an uploaded file contains, before anything is saved. */
export interface ImportPreview {
  id: string;
  kind: ImportKind;
  file_name: string;
  format: ImportFormat;
  /** Every column and what it's read as (null = not used). */
  columns: { header: string; used_as: string | null }[];
  /** Products, customers or stock counts found. */
  total: number;
  /** Of those, how many already exist (same handle, email or SKU). */
  existing: number;
  /** Variants across all products (products only). */
  variants: number;
  /** Image links to download (products only). */
  images: number;
  issues: ImportIssueView[];
  issue_counts: { errors: number; warnings: number };
  /** First few items, for a quick look ("Black Dantel Abaya · 3 variants"). */
  sample: { title: string; detail: string; exists: boolean }[];
}

export interface ImportJobView {
  id: string;
  kind: ImportKind;
  status: "ready" | "running" | "done" | "failed";
  file_name: string;
  update_existing: boolean;
  total: number;
  /** Items handled so far. */
  position: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Problems while reading and saving (first 200). */
  issues: ImportIssueView[];
  created_at: string;
  finished_at: string | null;
}
