import type { CsvTable } from "./csv";
import type { ImportIssue, ParsedImport } from "./mapping";

export interface ImportActor {
  store_id: string;
  user_id: string;
  request_id?: string;
  can_publish: boolean;
  can_adjust_inventory: boolean;
}

export type ImportOutcome = "created" | "updated" | "skipped";

/**
 * An import kind that lives in another module (an app), e.g. reviews. The module
 * registers it on start-up; upload, preview, steps and progress work as for products.
 */
export interface ImportHandler<T extends { row: number } = { row: number }> {
  /** Where downloaded pictures go: the store's Files, or kept out of it (review photos). */
  media_origin: "library" | "review";
  /** Throws when this store can't import these now (e.g. the app isn't installed). */
  check(storeId: string): Promise<void>;
  /** Reads the rows (and may look things up, e.g. which product each row is for). */
  parse(table: CsvTable, storeId: string): Promise<ParsedImport<T>>;
  /** Spreadsheet rows whose item is already in the store. */
  existing(storeId: string, items: T[]): Promise<Set<number>>;
  describe(item: T): { title: string; detail: string };
  label(item: T): string;
  images(items: T[]): number;
  save(
    item: T,
    ctx: {
      actor: ImportActor;
      update_existing: boolean;
      note: (level: ImportIssue["level"], message: string) => void;
      /** Downloads a picture link once per step (null when it fails; a warning is noted). */
      image: (src: string, alt: string) => Promise<string | null>;
    },
  ): Promise<ImportOutcome>;
  /** After each step, with the items saved in it. */
  afterStep?(storeId: string, saved: T[]): Promise<void>;
}
