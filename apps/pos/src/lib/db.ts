import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { PosBootstrap, PosCatalogItem } from "@cartforge/types";
import type { PosSyncEventInput as PosSyncEvent } from "@cartforge/validation";

/**
 * The register's local database (docs/POS.md §4). Everything needed to sell without a
 * connection lives here: the pairing, the catalog, the open shift, this device's sales
 * and the outbox of events waiting to reach the server.
 */
export const DB_NAME = "shopsyard-pos";
export const DB_VERSION = 2;

/** This device's pairing with a register. */
export interface DeviceRecord {
  key: "device";
  /** Long-lived device token; the server only keeps its hash. */
  token: string;
  bootstrap: PosBootstrap;
  paired_at: string;
  /** Server time of the last catalog download (for delta updates). */
  catalog_since: string | null;
  bootstrap_at: string;
}

export interface ShiftRecord {
  key: "shift";
  client_id: string;
  staff_id: string;
  opened_at: string;
  opening_float_minor: number;
}

/** A sale made on this device, kept for receipts, reprints and the shift report. */
export interface SaleRecord {
  client_id: string;
  shift_client_id: string;
  receipt_number: string;
  sold_at: string;
  staff_name: string;
  /** Exactly what was sent to the server. */
  data: Extract<PosSyncEvent, { type: "sale" }>["data"];
  /** Filled in once the server has it. */
  order_number: string | null;
}

export interface CashMoveRecord {
  client_id: string;
  shift_client_id: string;
  kind: "cash_in" | "cash_out";
  amount_minor: number;
  reason: string;
  occurred_at: string;
}

/** An event the server hasn't confirmed yet, sent in `seq` order. */
export interface OutboxRecord {
  seq?: number;
  client_id: string;
  event: PosSyncEvent;
  created_at: string;
  attempts: number;
  last_error: string | null;
}

interface PosDB extends DBSchema {
  device: { key: "device"; value: DeviceRecord };
  meta: { key: string; value: ShiftRecord | { key: string; value: number } };
  catalog: {
    key: string;
    value: PosCatalogItem;
    indexes: { barcode: string; sku: string };
  };
  outbox: { key: number; value: OutboxRecord; indexes: { client_id: string } };
  sales: { key: string; value: SaleRecord; indexes: { shift: string; sold_at: string } };
  cash: { key: string; value: CashMoveRecord; indexes: { shift: string } };
}

export type PosDatabase = IDBPDatabase<PosDB>;

let dbPromise: Promise<PosDatabase> | null = null;

export function db(): Promise<PosDatabase> {
  dbPromise ??= openDB<PosDB>(DB_NAME, DB_VERSION, {
    upgrade(database, oldVersion) {
      // Version 1 (POS-0) had placeholder stores and could never be paired: start fresh.
      if (oldVersion < 2) {
        for (const name of [...database.objectStoreNames]) database.deleteObjectStore(name);
        database.createObjectStore("device", { keyPath: "key" });
        database.createObjectStore("meta", { keyPath: "key" });
        const catalog = database.createObjectStore("catalog", { keyPath: "variant_id" });
        catalog.createIndex("barcode", "barcode");
        catalog.createIndex("sku", "sku");
        const outbox = database.createObjectStore("outbox", {
          keyPath: "seq",
          autoIncrement: true,
        });
        outbox.createIndex("client_id", "client_id", { unique: true });
        const sales = database.createObjectStore("sales", { keyPath: "client_id" });
        sales.createIndex("shift", "shift_client_id");
        sales.createIndex("sold_at", "sold_at");
        const cash = database.createObjectStore("cash", { keyPath: "client_id" });
        cash.createIndex("shift", "shift_client_id");
      }
    },
  });
  return dbPromise;
}

/** Test hook: close the open connection so the database can be deleted between tests. */
export async function resetDbForTests() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export async function getDevice(): Promise<DeviceRecord | null> {
  return (await (await db()).get("device", "device")) ?? null;
}

export async function pendingCount(): Promise<number> {
  return (await db()).count("outbox");
}

export async function getShift(): Promise<ShiftRecord | null> {
  const row = await (await db()).get("meta", "shift");
  return row && "client_id" in row ? row : null;
}

/** Next receipt number for this device: "<register code>-<device>-000123". */
export async function nextReceiptNumber(prefix: string): Promise<string> {
  const d = await db();
  const tx = d.transaction("meta", "readwrite");
  const row = await tx.store.get("receipt_seq");
  const next = (row && "value" in row ? row.value : 0) + 1;
  await tx.store.put({ key: "receipt_seq", value: next });
  await tx.done;
  return `${prefix}-${String(next).padStart(6, "0")}`;
}

/** Sign-out: the device forgets everything (after a revoke, or to pair elsewhere). */
export async function wipe(): Promise<void> {
  const d = await db();
  const tx = d.transaction(["device", "meta", "catalog", "outbox", "sales", "cash"], "readwrite");
  await Promise.all(
    (["device", "meta", "catalog", "outbox", "sales", "cash"] as const).map((s) =>
      tx.objectStore(s).clear(),
    ),
  );
  await tx.done;
}

/**
 * Asks the browser not to evict this register's data under storage pressure. Safari in
 * particular can clear site data of web apps that weren't used for a while.
 */
export async function persistStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
