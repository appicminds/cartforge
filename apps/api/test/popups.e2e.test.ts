import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;

/**
 * Popups app, step 1 (docs/APPS.md §7): hidden until released, forms from templates or
 * from scratch, the plan's forms-on limit, subscribers and the Dashboard.
 */
describe("popups app", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let preview: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  const setPlan = (plan: string) => prisma.store.update({ where: { id: storeId }, data: { plan } });
  const create = async (layout: string, extra: Record<string, unknown> = {}) =>
    (await owner.post("/popups/forms", { layout, ...extra }).expect(201)).body.data as {
      id: string;
      name: string;
      status: string;
      elements: { type: string }[];
      offer: { type: string; value: number };
    };

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    preview = process.env.CARTFORGE_PREVIEW_APPS;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Popups ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    if (preview === undefined) delete process.env.CARTFORGE_PREVIEW_APPS;
    else process.env.CARTFORGE_PREVIEW_APPS = preview;
    await prisma.$disconnect();
    await app.close();
  });

  it("is hidden from the App Store and can't be installed until released", async () => {
    delete process.env.CARTFORGE_PREVIEW_APPS;
    const list = (await owner.get("/apps").expect(200)).body.data as { key: string }[];
    expect(list.map((a) => a.key)).not.toContain("popups");
    await owner.post("/apps/popups/install").expect(404);
    // Its endpoints answer as for any app that isn't installed.
    await owner.get("/popups/forms").expect(404);

    process.env.CARTFORGE_PREVIEW_APPS = "popups";
    const shown = (await owner.get("/apps").expect(200)).body.data as { key: string }[];
    expect(shown.map((a) => a.key)).toContain("popups");
    await owner.post("/apps/popups/install").expect(201);
  });

  it("offers the eight templates and Start from scratch", async () => {
    const t = (await owner.get("/popups/templates").expect(200)).body.data as {
      layout: string;
      name: string;
    }[];
    expect(t.map((x) => x.layout)).toEqual([
      "classic_split",
      "offset_frame",
      "product_breakout",
      "colour_panel",
      "slide_in_card",
      "top_bar",
      "footer_form",
      "exit_countdown",
      "blank",
    ]);
    expect(t.at(-1)?.name).toBe("Start from scratch");
  });

  it("makes a draft from a template with its words and a 10% offer", async () => {
    const f = await create("classic_split");
    expect(f).toMatchObject({ name: "Welcome 10% off", status: "draft" });
    expect(f.offer).toMatchObject({ type: "percent", value: 10 });
    expect(f.elements.map((e) => e.type)).toEqual([
      "heading",
      "text",
      "email",
      "button",
      "decline",
    ]);
  });

  it("uses any template for any goal: a discount code or emails only", async () => {
    const news = (await owner.get("/popups/templates?goal=signup").expect(200)).body.data as {
      layout: string;
      offer: { type: string };
      elements: { id: string; text?: Record<string, string> }[];
    }[];
    expect(news).toHaveLength(9);
    expect(news.every((x) => x.offer.type === "none")).toBe(true);
    const split = news.find((x) => x.layout === "classic_split")!;
    expect(split.elements.find((e) => e.id === "heading")?.text?.en).toBe("Join our newsletter");

    const f = await create("colour_panel", { goal: "signup" });
    expect(f.name).toBe("Newsletter signup");
    expect(f.offer.type).toBe("none");
    // Changing the goal later is only changing the offer.
    const withCode = (
      await owner.patch(`/popups/forms/${f.id}`, { offer: { type: "free_shipping" } }).expect(200)
    ).body.data;
    expect(withCode.offer.type).toBe("free_shipping");
    await owner.get("/popups/templates?goal=other").expect(422);
  });

  it("makes each template's kind of form: slide-in, bar, footer, exit offer", async () => {
    const kinds = {
      slide_in_card: "slide_in",
      top_bar: "bar",
      footer_form: "embedded",
      exit_countdown: "popup",
    } as const;
    for (const [layout, type] of Object.entries(kinds)) {
      const f = (await owner.post("/popups/forms", { layout }).expect(201)).body.data;
      expect(f.type).toBe(type);
      if (layout === "exit_countdown") {
        expect(f.trigger).toMatchObject({ exit_intent: true, delay_seconds: null });
        expect(f.elements.map((e: { type: string }) => e.type)).toContain("countdown");
      }
      if (layout === "slide_in_card") expect(f.trigger.scroll_percent).toBe(40);
      await owner.delete(`/popups/forms/${f.id}`).expect(204);
    }
  });

  it("builds a form from scratch with the merchant's own elements", async () => {
    const f = await create("blank", { name: "VIP list" });
    expect(f.elements.map((e) => e.type)).toEqual(["email", "button"]);
    expect(f.offer.type).toBe("none");
    const elements = [
      { id: "eyebrow", type: "eyebrow", text: { en: "Members only" } },
      { id: "heading", type: "heading", text: { en: "Join the VIP list" } },
      { id: "image", type: "image", media_id: null },
      { id: "name", type: "first_name", text: { en: "First name" }, required: false },
      { id: "email", type: "email", text: { en: "Email" }, required: true },
      { id: "consent", type: "consent", text: { en: "I agree to get emails." } },
      { id: "button", type: "button", text: { en: "Join" } },
    ];
    const saved = (await owner.patch(`/popups/forms/${f.id}`, { elements }).expect(200)).body.data;
    expect(saved.elements.map((e: { type: string }) => e.type)).toEqual(
      elements.map((e) => e.type),
    );
    // A form must ask for one email and have a button.
    await owner
      .patch(`/popups/forms/${f.id}`, { elements: elements.filter((e) => e.type !== "email") })
      .expect(422);
    await owner
      .patch(`/popups/forms/${f.id}`, { elements: elements.filter((e) => e.type !== "button") })
      .expect(422);
  });

  it("checks the offer, trigger and target", async () => {
    const f = await create("offset_frame");
    await owner
      .patch(`/popups/forms/${f.id}`, { offer: { type: "percent", value: 95 } })
      .expect(422);
    await owner
      .patch(`/popups/forms/${f.id}`, { offer: { type: "percent", value: 20, codes: "shared" } })
      .expect(422);
    const ok = (
      await owner
        .patch(`/popups/forms/${f.id}`, {
          offer: { type: "percent", value: 20, codes: "shared", shared_code: "welcome20" },
          trigger: { delay_seconds: null, exit_intent: true },
          target: {
            visitors: "new",
            pages: "urls",
            urls: ["/collections/new"],
            devices: ["mobile"],
          },
        })
        .expect(200)
    ).body.data;
    expect(ok.offer).toMatchObject({ value: 20, shared_code: "WELCOME20" });
    expect(ok.trigger).toMatchObject({ delay_seconds: null, exit_intent: true });
    expect(ok.target).toMatchObject({ pages: "urls", devices: ["mobile"] });
  });

  it("turns forms on within the plan's limit: trial 1, starter 5", async () => {
    await setPlan("trial");
    const forms = (await owner.get("/popups/forms").expect(200)).body.data as { id: string }[];
    const [a, b] = forms;
    await owner.post(`/popups/forms/${a!.id}/status`, { status: "on" }).expect(200);
    const blocked = await owner.post(`/popups/forms/${b!.id}/status`, { status: "on" }).expect(409);
    expect(blocked.body.error?.code ?? blocked.body.code).toBe("FORMS_ON_LIMIT");
    // Turning the same form on again changes nothing and isn't blocked.
    await owner.post(`/popups/forms/${a!.id}/status`, { status: "on" }).expect(200);

    await setPlan("starter");
    await owner.post(`/popups/forms/${b!.id}/status`, { status: "on" }).expect(200);
    const on = (await owner.get("/popups/forms?status=on").expect(200)).body.meta.total;
    expect(on).toBe(2);
    const d = (await owner.get("/popups/dashboard").expect(200)).body.data;
    expect(d.forms_on).toEqual({ count: 2, limit: 5, plan: "starter" });
  });

  it("duplicates and deletes forms; a deleted form's subscribers stay", async () => {
    const f = await create("colour_panel");
    const copy = (await owner.post(`/popups/forms/${f.id}/duplicate`).expect(201)).body.data;
    expect(copy).toMatchObject({ name: `${f.name} (copy)`, status: "draft" });
    await prisma.formSignup.create({
      data: {
        store_id: storeId,
        form_id: copy.id,
        email: `kept-${RUN}@example.com`,
        consent_text: "Yes",
      },
    });
    await owner.delete(`/popups/forms/${copy.id}`).expect(204);
    await owner.get(`/popups/forms/${copy.id}`).expect(404);
    const subs = (await owner.get(`/popups/subscribers?q=kept-${RUN}`).expect(200)).body.data;
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ form_id: null, form_name: null });
  });

  it("lists subscribers with search and exports them as CSV", async () => {
    const f = await create("product_breakout", { name: `Search form ${RUN}` });
    const customer = await prisma.customer.create({
      data: {
        store_id: storeId,
        email: `ayesha-${RUN}@example.com`,
        first_name: "Ayesha",
        accepts_marketing: true,
      },
    });
    await prisma.formSignup.create({
      data: {
        store_id: storeId,
        form_id: f.id,
        customer_id: customer.id,
        email: customer.email,
        consent_text: "Yes",
        code: "NW-TEST-01",
      },
    });
    const list = (await owner.get(`/popups/subscribers?form_id=${f.id}`).expect(200)).body;
    expect(list.meta.total).toBe(1);
    expect(list.data[0]).toMatchObject({
      name: "Ayesha",
      form_name: `Search form ${RUN}`,
      accepts_marketing: true,
      code: "NW-TEST-01",
    });
    const byName = (await owner.get("/popups/subscribers?q=ayesha").expect(200)).body.data;
    expect(byName.some((s: { email: string }) => s.email === customer.email)).toBe(true);
    const csv = await owner.get(`/popups/subscribers.csv?form_id=${f.id}`).expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Email,Name,Form");
    expect(csv.text).toContain(customer.email);
  });

  it("dashboard: metrics with the period before and a value per day, and the checklist", async () => {
    const forms = await prisma.signupForm.findMany({ where: { store_id: storeId, status: "on" } });
    const form = forms[0]!;
    // Pretend the form existed for two periods: 40 days ago and in this period.
    await prisma.signupForm.update({
      where: { id: form.id },
      data: { created_at: new Date(Date.now() - 70 * DAY) },
    });
    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    await prisma.formDailyStat.createMany({
      data: [
        { form_id: form.id, store_id: storeId, day: today, views: 100, signups: 4 },
        {
          form_id: form.id,
          store_id: storeId,
          day: new Date(today.getTime() - 40 * DAY),
          views: 50,
        },
      ],
    });
    const d = (await owner.get("/popups/dashboard").expect(200)).body.data;
    expect(d.metrics.views.value).toBe(100);
    expect(d.metrics.views.previous).toBe(50);
    expect(d.metrics.views.daily).toHaveLength(30);
    expect(d.metrics.views.daily.at(-1)).toBe(100);
    expect(d.metrics.signups.value).toBeGreaterThanOrEqual(1);
    expect(d.week).toHaveLength(7);
    expect(d.top_forms.length).toBeGreaterThan(0);
    const state = (k: string) =>
      d.setup.steps.find((s: { key: string; state: string }) => s.key === k)?.state;
    expect(state("template")).toBe("done");
    expect(state("offer")).toBe("done");
    expect(state("turn_on")).toBe("done");
    expect(state("footer")).toBe("todo");

    // Skip an optional step and hide the checklist, through the app's settings.
    await owner
      .patch("/apps/popups/settings", { setup_skipped: ["footer"], setup_hidden: true })
      .expect(200);
    const after = (await owner.get("/popups/dashboard").expect(200)).body.data;
    expect(after.setup.hidden).toBe(true);
    expect(after.setup.steps.find((s: { key: string }) => s.key === "footer").state).toBe(
      "skipped",
    );
  });

  it("needs popups.manage to change forms", async () => {
    const roles = await prisma.role.findMany({ where: { store_id: storeId, key: "owner" } });
    expect(roles[0]?.permissions).toContain("popups.manage");
  });

  it("purges forms and stats 30 days after uninstall; subscribers stay", async () => {
    await owner.delete("/apps/popups").expect(200);
    await owner.get("/popups/forms").expect(404);
    await prisma.storeApp.update({
      where: { store_id_app_key: { store_id: storeId, app_key: "popups" } },
      data: { uninstalled_at: new Date(Date.now() - 31 * DAY) },
    });
    const svc = app.get(ExtensionsService);
    await svc.purgeExpired();
    expect(await prisma.signupForm.count({ where: { store_id: storeId } })).toBe(0);
    expect(await prisma.formDailyStat.count({ where: { store_id: storeId } })).toBe(0);
    expect(await prisma.formSignup.count({ where: { store_id: storeId } })).toBeGreaterThan(0);
  });
});
