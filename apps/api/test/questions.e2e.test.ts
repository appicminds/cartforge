import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { Mailer, type Email } from "../src/mail/mailer";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 13 (docs/APPS.md §6.12): shoppers ask about a product, the store answers,
 * the answer shows on the product page and the asker gets it by email.
 */
describe("product questions", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let edition: string | undefined;
  const sent: Email[] = [];
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const products: Record<string, { id: string; handle: string }> = {};
  const http = () => request(app.getHttpServer());
  const sf = (m: "get" | "post", path: string) =>
    http()[m](`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  const ask = (key: string, n: number, fields: Record<string, unknown> = {}) =>
    sf("post", `/products/${products[key]!.handle}/questions`)
      .set("X-Shopper-IP", `10.13.0.${n}`)
      .send({
        body: `Is it machine washable? (${n})`,
        asker_name: `Shopper ${n}`,
        asker_email: `asker-${n}-${RUN}@example.com`,
        ...fields,
      });
  const list = async (query = "") =>
    (await owner.get(`/reviews/questions${query}`).expect(200)).body;

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp([
      {
        provide: Mailer,
        useValue: { enabled: true, send: async (e: Email) => (sent.push(e), true) },
      },
    ]);
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Questions ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    for (const k of ["shirt", "mug"]) {
      const p = (
        await owner
          .post("/products", {
            title: k[0]!.toUpperCase() + k.slice(1),
            handle: `qa-${k}-${RUN}`,
            price_minor: 5000,
            status: "active",
            inventory_quantity: 50,
          })
          .expect(201)
      ).body.data;
      products[k] = { id: p.id, handle: p.handle };
    }
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("is not there until the app is installed", async () => {
    await sf("get", `/products/${products.shirt!.handle}/questions`).expect(404);
    await ask("shirt", 1).expect(404);
    await owner.post("/apps/reviews/install").expect(201);
    await owner
      .patch("/apps/reviews/settings", { notify_emails: [`team-${RUN}@example.com`] })
      .expect(200);
  });

  it("takes a question, keeps it pending and tells the store", async () => {
    sent.length = 0;
    expect((await ask("shirt", 1).expect(201)).body.data).toEqual({ status: "pending" });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(`team-${RUN}@example.com`);
    expect(sent[0]!.subject).toBe("New question about Shirt");
    expect(sent[0]!.text).toContain("Shopper 1 asked about Shirt.");
    expect(sent[0]!.text).toContain("Is it machine washable? (1)");
    expect(sent[0]!.text).toMatch(/\/admin\/apps\/reviews\/questions\?question=[0-9a-f-]{36}/);

    // Not on the product page until it's answered.
    const page = (await sf("get", `/products/${products.shirt!.handle}/questions`).expect(200))
      .body;
    expect(page.data).toEqual([]);
    expect(page.form).toBe("anyone");

    // A double click is kept once; a filled-in honeypot is not kept at all.
    await ask("shirt", 1).expect(201);
    await ask("shirt", 2, { website: "http://spam.example" }).expect(201);
    const pending = await list();
    expect(pending.data).toHaveLength(1);
    expect(pending.counts).toMatchObject({ pending: 1, answered: 0, hidden: 0 });
  });

  it("checks what the shopper sends", async () => {
    const r = await ask("shirt", 3, { body: "", asker_name: "", asker_email: "nope" }).expect(422);
    const paths = (r.body.error.fields as { path: string }[]).map((f) => f.path).sort();
    expect(paths).toEqual(["asker_email", "asker_name", "body"]);
    await ask("shirt", 3, { asker_email: undefined }).expect(422);
    await ask("shirt", 3, { body: "x".repeat(1001) }).expect(422);
    await sf("post", "/products/no-such-product/questions")
      .send({ body: "Hi?", asker_name: "A", asker_email: `a-${RUN}@example.com` })
      .expect(404);
  });

  it("limits questions from one address about one product", async () => {
    for (let i = 0; i < 4; i++)
      await ask("mug", 9, {
        body: `Question ${i}?`,
        asker_email: `m${i}-${RUN}@example.com`,
      }).expect(201);
    // 5th is fine (one of them already counted: 4 + 1 = 5), the 6th is not.
    await ask("mug", 9, { body: "Question 4?" }).expect(201);
    const r = await ask("mug", 9, { body: "Question 5?" }).expect(429);
    expect(r.body.error.message).toMatch(/several questions about this product today/);
    // Another product is fine.
    await ask("shirt", 9, { body: "And this one?" }).expect(201);
  });

  it("lists, searches and counts by tab", async () => {
    const all = await list("?status=all");
    expect(all.counts.pending).toBe(7);
    expect(all.data).toHaveLength(7);
    // Pending: oldest first, so the earliest question is on top.
    const pending = await list();
    expect(pending.data[0].body).toBe("Is it machine washable? (1)");
    expect(pending.data[0].asker_email).toBe(`asker-1-${RUN}@example.com`);
    expect(pending.data[0].product).toMatchObject({
      title: "Shirt",
      handle: products.shirt!.handle,
    });
    expect((await list("?q=washable")).data).toHaveLength(1);
    expect((await list(`?q=m3-${RUN}`)).data).toHaveLength(1);
    expect((await list(`?product_id=${products.mug!.id}`)).data).toHaveLength(5);
    await owner.get("/reviews/questions?status=nope").expect(422);
    await owner.get("/reviews/questions/not-a-uuid").expect(404);
  });

  it("answers: shows it on the product page and emails the asker once", async () => {
    const q = (await list("?q=washable")).data[0];
    sent.length = 0;
    const answered = (
      await owner
        .patch(`/reviews/questions/${q.id}`, { answer: "Yes, on a cold, gentle cycle." })
        .expect(200)
    ).body.data;
    expect(answered).toMatchObject({ status: "answered", answer_emailed: true });
    expect(answered.answered_at).toBeTruthy();
    expect(sent).toHaveLength(1);
    const mail = sent[0]!;
    expect(mail.to).toBe(`asker-1-${RUN}@example.com`);
    expect(mail.subject).toBe(`Questions ${RUN} answered your question`);
    expect(mail.text).toContain("Is it machine washable? (1)");
    expect(mail.text).toContain("Yes, on a cold, gentle cycle.");
    expect(mail.text).toContain(`/products/${products.shirt!.handle}#questions`);

    const page = (await sf("get", `/products/${products.shirt!.handle}/questions`).expect(200))
      .body;
    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toEqual({
      id: q.id,
      body: "Is it machine washable? (1)",
      asker_name: "Shopper 1",
      answer: "Yes, on a cold, gentle cycle.",
      answered_at: expect.any(String),
      created_at: expect.any(String),
    });
    // Nothing private on the product page.
    const raw = JSON.stringify(page);
    expect(raw).not.toContain("@example.com");
    expect(raw).not.toMatch(/ip_hash|customer_id|answered_by/);

    // A changed answer, hidden and shown again: no second email.
    sent.length = 0;
    await owner
      .patch(`/reviews/questions/${q.id}`, { answer: "Yes: cold water, gentle cycle." })
      .expect(200);
    const hidden = (
      await owner.patch(`/reviews/questions/${q.id}`, { visibility: "hidden" }).expect(200)
    ).body.data;
    expect(hidden.status).toBe("hidden");
    expect(
      (await sf("get", `/products/${products.shirt!.handle}/questions`).expect(200)).body.data,
    ).toEqual([]);
    const shown = (
      await owner.patch(`/reviews/questions/${q.id}`, { visibility: "shown" }).expect(200)
    ).body.data;
    expect(shown).toMatchObject({ status: "answered", answer: "Yes: cold water, gentle cycle." });
    expect(sent).toEqual([]);
    expect((await list()).counts).toMatchObject({ pending: 6, answered: 1, hidden: 0 });

    // A hidden pending question, shown again, is still pending.
    const other = (await list()).data[0];
    await owner.patch(`/reviews/questions/${other.id}`, { visibility: "hidden" }).expect(200);
    expect(
      (await owner.patch(`/reviews/questions/${other.id}`, { visibility: "shown" }).expect(200))
        .body.data.status,
    ).toBe("pending");
    await owner.patch(`/reviews/questions/${other.id}`, {}).expect(422);

    const audit = await prisma.auditLog.findMany({
      where: { store_id: storeId, resource_id: q.id },
      orderBy: { created_at: "asc" },
      select: { action: true },
    });
    expect(audit.map((a) => a.action)).toEqual([
      "question.answered",
      "question.answer_changed",
      "question.hidden",
      "question.shown",
    ]);
  });

  it("lets the store add a question with its answer, and delete one", async () => {
    sent.length = 0;
    const added = (
      await owner
        .post("/reviews/questions", {
          product_id: products.mug!.id,
          body: "Is it dishwasher safe?",
          answer: "Yes, top rack.",
        })
        .expect(201)
    ).body.data;
    expect(added).toMatchObject({
      status: "answered",
      added_by_store: true,
      asker_name: `Questions ${RUN}`,
      asker_email: null,
    });
    expect(sent).toEqual([]);
    const page = (await sf("get", `/products/${products.mug!.handle}/questions`).expect(200)).body;
    expect(page.data.map((d: { body: string }) => d.body)).toEqual(["Is it dishwasher safe?"]);

    const bare = (
      await owner
        .post("/reviews/questions", { product_id: products.mug!.id, body: "Microwave?" })
        .expect(201)
    ).body.data;
    expect(bare.status).toBe("pending");
    await owner
      .post("/reviews/questions", { product_id: crypto.randomUUID(), body: "Hm?" })
      .expect(422);

    await owner.delete(`/reviews/questions/${bare.id}`).expect(204);
    await owner.get(`/reviews/questions/${bare.id}`).expect(404);
    await owner.delete(`/reviews/questions/${bare.id}`).expect(404);
  });

  it("follows who may ask, and the alert switch", async () => {
    await owner
      .patch("/apps/reviews/settings", { questions_form: "customers", new_question_alert: false })
      .expect(200);
    const r = await ask("shirt", 20).expect(401);
    expect(r.body.error.message).toBe("Sign in to ask a question.");
    expect(
      (await sf("get", `/products/${products.shirt!.handle}/questions`).expect(200)).body.form,
    ).toBe("customers");

    await owner.patch("/apps/reviews/settings", { questions_form: "anyone" }).expect(200);
    sent.length = 0;
    await ask("shirt", 21).expect(201);
    expect(sent).toEqual([]);

    await owner.patch("/apps/reviews/settings", { questions_form: "off" }).expect(200);
    await ask("shirt", 22).expect(404);
    // Answered questions still show.
    expect(
      (await sf("get", `/products/${products.shirt!.handle}/questions`).expect(200)).body,
    ).toMatchObject({ form: "off", meta: { total: 1 } });
  });

  it("keeps stores apart", async () => {
    const q = (await list("?status=all")).data[0];
    const nw = await login(app, "owner@cartforge.test");
    const northwind = await prisma.store.findFirstOrThrow({
      where: { name: "Northwind Goods" },
      select: { id: true },
    });
    const otherStore = api(app, nw, northwind.id);
    await otherStore.get(`/reviews/questions/${q.id}`).expect((res) => {
      expect([403, 404]).toContain(res.status);
    });
  });
});
