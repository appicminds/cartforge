import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, getDevice, pendingCount, resetDbForTests } from "./db";

describe("register database", () => {
  beforeEach(async () => {
    await resetDbForTests();
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase("shopsyard-pos");
      req.onsuccess = resolve;
      req.onerror = reject;
    });
  });

  it("starts unpaired with an empty outbox", async () => {
    expect(await getDevice()).toBeNull();
    expect(await pendingCount()).toBe(0);
  });

  it("keeps sales in the outbox until they sync, and finds items by barcode", async () => {
    const d = await db();
    await d.put("outbox", {
      client_id: "c1",
      kind: "sale",
      payload: { total_minor: 1000 },
      created_at: new Date().toISOString(),
      attempts: 0,
      last_error: null,
    });
    await d.put("catalog", {
      id: "v1",
      product_id: "p1",
      title: "Kettle",
      barcode: "8964000123456",
      sku: "KET-1",
      price_minor: 2500,
      updated_at: new Date().toISOString(),
    });
    expect(await pendingCount()).toBe(1);
    expect((await d.getFromIndex("catalog", "barcode", "8964000123456"))?.title).toBe("Kettle");
  });
});
