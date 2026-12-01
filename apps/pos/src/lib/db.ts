import { openDB, type DBSchema, type IDBPDatabase } from "idb";

/**
 * The register's local database (docs/POS.md §4). Everything the register needs to sell
 * without a connection lives here: its pairing, the catalog snapshot, and the outbox of
 * sales and shift events waiting to sync. POS-0 creates the stores; POS-1 fills them.
 */
export const DB_NAME = "shopsyard-pos";
export const DB_VERSION = 1;

/** This device's pairing with a register, once paired (POS-1). */
export interface DeviceRecord {
  key: "device";
  device_id: string;
  store_id: string;
  store_name: string;
  register_id: string;
  register_name: string;
  location_name: string;
  /** Long-lived device token; the server only keeps its hash. */
  token: string;
  paired_at: string;
}

export interface CatalogRecord {
  /** Variant id. */
  id: string;
  product_id: string;
  title: string;
  barcode: string | null;
  sku: string | null;
  price_minor: number;
  updated_at: string;
}

/** A sale, shift or cash movement made on this device that the server hasn't confirmed. */
export interface OutboxRecord {
  client_id: string;
  kind: "sale" | "shift_open" | "shift_close" | "cash_movement";
  payload: unknown;
  created_at: string;
  attempts: number;
  last_error: string | null;
}

interface PosDB extends DBSchema {
  device: { key: "device"; value: DeviceRecord };
  catalog: { key: string; value: CatalogRecord; indexes: { barcode: string; sku: string } };
  outbox: { key: string; value: OutboxRecord; indexes: { created_at: string } };
}

let dbPromise: Promise<IDBPDatabase<PosDB>> | null = null;

export function db(): Promise<IDBPDatabase<PosDB>> {
  dbPromise ??= openDB<PosDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      database.createObjectStore("device", { keyPath: "key" });
      const catalog = database.createObjectStore("catalog", { keyPath: "id" });
      catalog.createIndex("barcode", "barcode");
      catalog.createIndex("sku", "sku");
      const outbox = database.createObjectStore("outbox", { keyPath: "client_id" });
      outbox.createIndex("created_at", "created_at");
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

/**
 * Asks the browser not to evict this register's data under storage pressure. Safari in
 * particular can clear site data of web apps that weren't used for a while.
 */
export async function persistStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
