import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { EmailDomains, type ProviderDomain } from "../src/mail/email-domains";
import { Mailer } from "../src/mail/mailer";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const senderOf = async (m: Mailer, e: { storeId?: string; fromName?: string }) =>
  String((await m.sender(e)) ?? "");

/** Settings → Email: store emails come from the store email once its domain is verified. */
describe("store email domain", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const domain = `fajr-${RUN}.example.com`;
  // Resend, as far as these tests need it.
  const provider = {
    available: true,
    platformDomain: "shopsyard.com",
    verified: false,
    removed: [] as string[],
    record: (status: string): ProviderDomain => ({
      id: `dom_${RUN}`,
      name: domain,
      status,
      records: [
        { type: "TXT", name: "resend._domainkey", value: "p=MIGf…", status },
        { type: "CNAME", name: "send", value: "send.forge.rmta.net", status },
        // Receiving: must never be shown (it would take the merchant's inbox away).
        { type: "MX", name: "@", value: "receive.forge.rmta.net", priority: 10, status },
      ],
    }),
    add: async (name: string) => {
      expect(name).toBe(domain);
      return provider.record("not_started");
    },
    get: async () => provider.record(provider.verified ? "verified" : "pending"),
    verify: async () => provider.record(provider.verified ? "verified" : "pending"),
    remove: async (id: string) => {
      provider.removed.push(id);
    },
  };

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp([{ provide: EmailDomains, useValue: provider }]);
    const merchant = await login(app, "other@cartforge.test");
    const created = (
      await request(app.getHttpServer())
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Fajr ${RUN}`, currency: "AED" })
        .expect(201)
    ).body.data;
    storeId = created.store_id;
    owner = api(app, merchant, storeId);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  const setEmail = (contact_email: string) =>
    prisma.store.update({ where: { id: storeId }, data: { contact_email } });

  it("a free mailbox can't be sent from", async () => {
    await setEmail("fajr.shop@gmail.com");
    const v = (await owner.get("/store/email-domain").expect(200)).body.data;
    expect(v.status).toBe("unavailable");
    expect(v.reason).toMatch(/gmail\.com/);
    await owner.post("/store/email-domain").expect(409);
  });

  it("the store's own domain: records to add, then emails come from the store email", async () => {
    await setEmail(`orders@${domain}`);
    const mailer = app.get(Mailer);
    expect(await senderOf(mailer, { storeId, fromName: `Fajr ${RUN}` })).not.toContain(domain);

    const started = (await owner.post("/store/email-domain").expect(200)).body.data;
    expect(started).toMatchObject({ domain, status: "not_started" });
    expect(started.records[0]).toMatchObject({ type: "TXT", name: "resend._domainkey" });

    const pending = (await owner.post("/store/email-domain/check").expect(200)).body.data;
    expect(pending.status).toBe("pending");
    expect(await senderOf(mailer, { storeId, fromName: `Fajr ${RUN}` })).not.toContain(domain);

    provider.verified = true;
    const verified = (await owner.post("/store/email-domain/check").expect(200)).body.data;
    expect(verified.status).toBe("verified");
    expect(verified.sending_from).toBe(`"Fajr ${RUN}" <orders@${domain}>`);
    expect(await senderOf(mailer, { storeId, fromName: `Fajr ${RUN}` })).toBe(
      `"Fajr ${RUN}" <orders@${domain}>`,
    );
    // Emails of other stores, and platform emails, are untouched.
    expect(await senderOf(mailer, { fromName: "ShopsYard" })).not.toContain(domain);

    // Another address on the same domain is fine; another domain is not verified.
    await setEmail(`hello@${domain}`);
    expect(await senderOf(mailer, { storeId, fromName: "Fajr" })).toBe(`"Fajr" <hello@${domain}>`);
    await setEmail(`orders@elsewhere-${RUN}.example.com`);
    expect(await senderOf(mailer, { storeId, fromName: "Fajr" })).not.toContain("elsewhere");
    expect((await owner.get("/store/email-domain").expect(200)).body.data.status).toBe("none");
    await setEmail(`orders@${domain}`);
  });

  it("another store can't claim a domain that's taken", async () => {
    const other = await prisma.store.findFirstOrThrow({ where: { id: { not: storeId } } });
    const before = other.contact_email;
    await prisma.store.update({
      where: { id: other.id },
      data: { contact_email: `sales@${domain}` },
    });
    const merchantOwner = await login(app, "owner@cartforge.test");
    const res = await api(app, merchantOwner, other.id).post("/store/email-domain");
    expect([403, 409]).toContain(res.status);
    await prisma.store.update({ where: { id: other.id }, data: { contact_email: before } });
  });

  it("stopping goes back to the platform address", async () => {
    const v = (await owner.delete("/store/email-domain").expect(200)).body.data;
    expect(v.status).toBe("none");
    expect(provider.removed).toContain(`dom_${RUN}`);
    expect(await senderOf(app.get(Mailer), { storeId, fromName: "Fajr" })).not.toContain(domain);
  });

  it("connecting the domain shows the email records beside the website's", async () => {
    provider.verified = false;
    const added = (
      await owner
        .post("/domains")
        .send({ hostname: `www.${domain}` })
        .expect(201)
    ).body.data;
    expect(added.email).toMatchObject({ status: "not_started" });
    const names = added.dns.map((r: { type: string; name: string }) => `${r.type} ${r.name}`);
    // The website's records first (their target depends on the installation), then email's.
    expect(names[0]).toBe(`TXT _shopsyard-verify.www.${domain}`);
    expect(names.slice(-3)).toEqual([
      `TXT resend._domainkey.${domain}`,
      `CNAME send.${domain}`,
      `TXT _dmarc.${domain}`,
    ]);
    expect(names.some((n: string) => n.startsWith("MX"))).toBe(false);
    // Names as DNS providers ask for them (the zone is example.com), grouped for the page.
    const sub = domain.replace(/\.example\.com$/, "");
    expect(added.dns.at(-1)).toMatchObject({
      optional: true,
      group: "dmarc",
      host: `_dmarc.${sub}`,
    });
    expect(added.dns.map((r: { host: string; group: string }) => `${r.group} ${r.host}`)).toEqual(
      expect.arrayContaining([`dkim resend._domainkey.${sub}`, `sending send.${sub}`]),
    );

    // Verify checks the email records too, even while the website's aren't found yet.
    provider.verified = true;
    await owner.post(`/domains/${added.id}/verify`).expect(422);
    const listed = (await owner.get("/domains").expect(200)).body.data;
    const row = listed.find((d: { id: string }) => d.id === added.id);
    expect(row.email).toMatchObject({
      status: "verified",
      sending_from: `"Fajr ${RUN}" <orders@${domain}>`,
    });

    // With the store email elsewhere, the domain says how to send from it instead.
    await setEmail("fajr.shop@gmail.com");
    const other = (await owner.get("/domains").expect(200)).body.data.find(
      (d: { id: string }) => d.id === added.id,
    );
    expect(other.email.status).toBe("other_email");
    expect(other.email.note).toMatch(new RegExp(`orders@${domain.replace(/\./g, "\\.")}`));
    await setEmail(`orders@${domain}`);

    // Disconnecting the domain stops emails coming from it.
    provider.removed.length = 0;
    await owner.delete(`/domains/${added.id}`).expect(204);
    expect(provider.removed).toContain(`dom_${RUN}`);
    expect(await senderOf(app.get(Mailer), { storeId, fromName: "Fajr" })).not.toContain(domain);
  });
});
