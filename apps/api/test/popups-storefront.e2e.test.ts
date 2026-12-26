import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { PopupsStorefrontService } from "../src/popups/popups-storefront.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/** Popups step 2 (docs/APPS.md §7.8): signup on the storefront. */
describe("popups on the storefront", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let preview: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let formId = "";
  let ip = 0;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  // Each test its own shopper address, so rate limits don't carry over.
  const shop = (method: "get" | "post", path: string) => {
    const agent = http();
    return agent[method](`/api/v1/storefront/popups${path}`)
      .set("X-Store-Id", storeId)
      .set("X-Shopper-Ip", `203.0.113.${(ip += 1) % 250}`);
  };
  const signup = (body: Record<string, unknown>, id = formId) =>
    shop("post", `/forms/${id}/signup`).send({ elapsed_ms: 4000, ...body });

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    preview = process.env.CARTFORGE_PREVIEW_APPS;
    process.env.CARTFORGE_EDITION = "saas";
    process.env.CARTFORGE_PREVIEW_APPS = "popups";
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Popups shop ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    await prisma.store.update({ where: { id: storeId }, data: { status: "active" } });
    owner = api(app, merchant, storeId);
    await owner.post("/apps/popups/install").expect(201);
    await owner.patch("/apps/popups/settings", { double_opt_in: "never" }).expect(200);
    formId = (await owner.post("/popups/forms", { layout: "classic_split" }).expect(201)).body.data
      .id;
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    if (preview === undefined) delete process.env.CARTFORGE_PREVIEW_APPS;
    else process.env.CARTFORGE_PREVIEW_APPS = preview;
    await prisma.$disconnect();
    await app.close();
  });

  it("shows only forms that are on, without the shared code", async () => {
    expect((await shop("get", "/forms").expect(200)).body.data.forms).toEqual([]);
    await signup({ email: "early@example.com" }).expect(404);
    await owner
      .patch(`/popups/forms/${formId}`, {
        offer: { type: "percent", value: 15, codes: "unique", expires_days: 10 },
      })
      .expect(200);
    await owner.post(`/popups/forms/${formId}/status`, { status: "on" }).expect(200);
    const res = await shop("get", "/forms").expect(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const { forms, consent_text } = res.body.data;
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({ id: formId, type: "popup", ends_at: null });
    expect(forms[0].offer).toEqual({ type: "percent", value: 15, min_subtotal_minor: null });
    expect(forms[0].target.market_ids).toBeUndefined();
    expect(consent_text).toContain(`Popups shop ${RUN}`);
  });

  it("counts a view once per shopper per day", async () => {
    const view = () =>
      http()
        .post(`/api/v1/storefront/popups/forms/${formId}/events`)
        .set("X-Store-Id", storeId)
        .set("X-Shopper-Ip", "198.51.100.7")
        .send({ event: "view" })
        .expect(200);
    expect((await view()).body.data.counted).toBe(true);
    expect((await view()).body.data.counted).toBe(false);
    const stat = await prisma.formDailyStat.findMany({ where: { form_id: formId } });
    expect(stat[0]?.views).toBe(1);
  });

  it("signs a shopper up with a one-time code and marketing consent", async () => {
    const email = `ayesha-${RUN}@example.com`;
    const res = await signup({ email: email.toUpperCase(), first_name: "Ayesha" }).expect(200);
    const data = res.body.data;
    expect(data.status).toBe("subscribed");
    expect(data.code).toMatch(/^WELCOME-[A-Z2-9]{8}$/);
    expect(Date.parse(data.code_ends_at) - Date.now()).toBeGreaterThan(9 * 86_400_000);

    const discount = await prisma.discount.findFirst({
      where: { store_id: storeId, code: data.code },
    });
    expect(discount).toMatchObject({
      usage_limit: 1,
      once_per_customer: true,
      value_type: "percent",
    });
    expect(Number(discount!.value)).toBe(1500);
    const customer = await prisma.customer.findFirst({ where: { store_id: storeId, email } });
    expect(customer).toMatchObject({ first_name: "Ayesha", accepts_marketing: true });
    const row = await prisma.formSignup.findFirst({ where: { store_id: storeId, email } });
    expect(row).toMatchObject({
      code: data.code,
      discount_id: discount!.id,
      customer_id: customer!.id,
    });
    expect(row!.consent_text).toContain("marketing emails");
    expect(row!.ip_hash).toMatch(/^[0-9a-f]{64}$/);

    // Signing up again gives no second code.
    const again = (await signup({ email }).expect(200)).body.data;
    expect(again).toEqual({ status: "already", code: null, code_ends_at: null });
    expect(await prisma.discount.count({ where: { store_id: storeId } })).toBe(1);
  });

  it("asks for what the form asks for, and the consent box when it has one", async () => {
    const f = (await owner.post("/popups/forms", { layout: "blank" }).expect(201)).body.data;
    await owner
      .patch(`/popups/forms/${f.id}`, {
        elements: [
          { id: "name", type: "first_name", text: { en: "First name" }, required: true },
          { id: "email", type: "email", text: { en: "Email" }, required: true },
          { id: "consent", type: "consent", text: { en: "Yes, send me emails." } },
          { id: "button", type: "button", text: { en: "Join" } },
        ],
      })
      .expect(200);
    await owner.post(`/popups/forms/${formId}/status`, { status: "off" }).expect(200);
    await owner.post(`/popups/forms/${f.id}/status`, { status: "on" }).expect(200);
    const bad = await signup({ email: `no-${RUN}@example.com` }, f.id).expect(422);
    const paths = JSON.stringify(bad.body);
    expect(paths).toContain("first_name");
    expect(paths).toContain("consent");
    const ok = await signup(
      { email: `sara-${RUN}@example.com`, first_name: "Sara", consent: true },
      f.id,
    ).expect(200);
    expect(ok.body.data).toMatchObject({ status: "subscribed", code: null });
    const row = await prisma.formSignup.findFirst({ where: { email: `sara-${RUN}@example.com` } });
    expect(row?.consent_text).toBe("Yes, send me emails.");
    await owner.post(`/popups/forms/${f.id}/status`, { status: "off" }).expect(200);
    await owner.post(`/popups/forms/${formId}/status`, { status: "on" }).expect(200);
  });

  it("answers bots normally but keeps nothing", async () => {
    const email = `bot-${RUN}@example.com`;
    await signup({ email, website: "http://spam.example" }).expect(200);
    await signup({ email, elapsed_ms: 200 }).expect(200);
    expect(await prisma.formSignup.count({ where: { email } })).toBe(0);
  });

  it("shares one code when the form uses a shared code", async () => {
    await owner
      .patch(`/popups/forms/${formId}`, {
        offer: { type: "free_shipping", codes: "shared", shared_code: `ship${RUN}`.slice(0, 30) },
      })
      .expect(200);
    const a = (await signup({ email: `a-${RUN}@example.com` }).expect(200)).body.data;
    const b = (await signup({ email: `b-${RUN}@example.com` }).expect(200)).body.data;
    expect(a.code).toBe(`SHIP${RUN}`.slice(0, 30).toUpperCase());
    expect(b.code).toBe(a.code);
    const d = await prisma.discount.findMany({ where: { store_id: storeId, code: a.code } });
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: "shipping", usage_limit: null });
  });

  it("double opt-in: the code comes after the confirm link", async () => {
    await owner.patch("/apps/popups/settings", { double_opt_in: "always" }).expect(200);
    const email = `confirm-${RUN}@example.com`;
    const first = (await signup({ email }).expect(200)).body.data;
    expect(first).toEqual({ status: "confirm_email", code: null, code_ends_at: null });
    const row = await prisma.formSignup.findFirstOrThrow({ where: { email } });
    expect(row.confirmed_at).toBeNull();
    expect(row.confirm_sent_at).not.toBeNull();
    expect(await prisma.customer.count({ where: { store_id: storeId, email } })).toBe(0);
    // Signing up again before confirming doesn't subscribe them either.
    expect((await signup({ email }).expect(200)).body.data.status).toBe("confirm_email");

    await shop("post", "/confirm")
      .send({ token: "AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA" })
      .expect(404);
    const token = app.get(PopupsStorefrontService).confirmToken(row.id);
    const done = (await shop("post", "/confirm").send({ token }).expect(200)).body.data;
    expect(done.status).toBe("subscribed");
    expect(done.code).toBeTruthy();
    const after = await prisma.formSignup.findFirstOrThrow({ where: { email } });
    expect(after.confirmed_at).not.toBeNull();
    expect(
      await prisma.customer.findFirst({
        where: { store_id: storeId, email, accepts_marketing: true },
      }),
    ).not.toBeNull();
    // The link works again and shows the same code.
    expect((await shop("post", "/confirm").send({ token }).expect(200)).body.data.code).toBe(
      done.code,
    );
    await owner.patch("/apps/popups/settings", { double_opt_in: "never" }).expect(200);
  });

  it("stops showing a form once its offer has ended", async () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    await owner
      .patch(`/popups/forms/${formId}`, { offer: { type: "percent", value: 10, ends_at: soon } })
      .expect(200);
    const live = (await shop("get", "/forms").expect(200)).body.data.forms;
    expect(live[0].ends_at).toBe(new Date(soon).toISOString());
    await owner
      .patch(`/popups/forms/${formId}`, {
        offer: { type: "percent", value: 10, ends_at: new Date(Date.now() - 1000).toISOString() },
      })
      .expect(200);
    expect((await shop("get", "/forms").expect(200)).body.data.forms).toEqual([]);
  });

  it("is not there once the app is uninstalled", async () => {
    await owner.delete("/apps/popups").expect(200);
    await shop("get", "/forms").expect(404);
  });
});
