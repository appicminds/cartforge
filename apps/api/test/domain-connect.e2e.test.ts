import { generateKeyPairSync, verify as verifySignature } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { EmailDomains, type ProviderDomain } from "../src/mail/email-domains";
import { DOMAIN_CONNECT_HTTP } from "../src/platform/domain-connect";
import { DNS_RESOLVER } from "../src/platform/domain-provider";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/** One-click DNS setup (Domain Connect): the merchant's DNS provider adds the records. */
describe("domain connect", () => {
  const ENV_KEYS = [
    "CARTFORGE_EDITION",
    "PLATFORM_DOMAIN",
    "PLATFORM_IP",
    "DOMAIN_CONNECT_PRIVATE_KEY",
  ] as const;
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const zone = `dc-${RUN}.com`;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId = "";

  // The merchant's DNS: which provider runs the zone.
  const dnsTxt = new Map<string, string>([[`_domainconnect.${zone}`, "dc.example-dns.com/api"]]);
  const fakeDns = {
    resolveTxt: async (name: string) => {
      const v = dnsTxt.get(name);
      if (v === undefined) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
      return [[v]];
    },
  };
  // The provider's Domain Connect API.
  const supported = new Set<string>();
  const fetched: string[] = [];
  const fakeHttp = async (url: string) => {
    fetched.push(url);
    if (url === `https://dc.example-dns.com/api/v2/${zone}/settings`)
      return {
        providerName: "exampledns",
        providerDisplayName: "Example DNS",
        urlSyncUX: "https://dcc.example-dns.com/manage",
        urlAPI: "https://dc.example-dns.com/api",
      };
    const m = /\/v2\/domainTemplates\/providers\/shopsyard\.com\/services\/([\w-]+)$/.exec(url);
    return m && supported.has(m[1]!) ? { serviceId: m[1] } : null;
  };
  // Resend's records for the domain.
  const emailDomains = {
    available: true,
    platformDomain: "shopsyard.com",
    record: (status: string): ProviderDomain => ({
      id: `dom_${RUN}`,
      name: zone,
      status,
      records: [
        { type: "TXT", name: "resend._domainkey", value: "p=MIGfKEY", status },
        {
          type: "MX",
          name: "send",
          value: "feedback-smtp.us-east-1.amazonses.com",
          priority: 10,
          status,
        },
        { type: "TXT", name: "send", value: "v=spf1 include:amazonses.com ~all", status },
        { type: "CNAME", name: "rsend", value: "send.forge.rmta.net", status },
      ],
    }),
    add: async () => emailDomains.record("not_started"),
    get: async () => emailDomains.record("pending"),
    verify: async () => emailDomains.record("pending"),
    remove: async () => undefined,
  };

  beforeAll(async () => {
    process.env.CARTFORGE_EDITION = "saas";
    process.env.PLATFORM_DOMAIN = `shops-${RUN}.test`;
    process.env.PLATFORM_IP = "203.0.113.10";
    process.env.DOMAIN_CONNECT_PRIVATE_KEY = privateKey
      .export({ format: "der", type: "pkcs8" })
      .toString("base64");
    app = await createTestApp([
      { provide: DNS_RESOLVER, useValue: fakeDns },
      { provide: DOMAIN_CONNECT_HTTP, useValue: fakeHttp },
      { provide: EmailDomains, useValue: emailDomains },
    ]);
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await request(app.getHttpServer())
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Connect ${RUN}`, currency: "USD" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    await prisma.store.update({
      where: { id: storeId },
      data: { contact_email: `orders@${zone}` },
    });
  });

  afterAll(async () => {
    for (const k of ENV_KEYS)
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    await prisma.$disconnect();
    await app.close();
  });

  const add = async (hostname: string) =>
    (await owner.post("/domains", { hostname }).expect(201)).body.data as {
      id: string;
      dns: { name: string; value: string }[];
    };
  const connect = async (id: string) =>
    (await owner.get(`/domains/${id}/connect`).expect(200)).body.data;

  it("links to the provider's approval page, signed, with the website and email records", async () => {
    supported.clear();
    supported.add("website-email").add("website");
    const d = await add(zone);
    const verify = d.dns.find((r) => r.name === `_shopsyard-verify.${zone}`)!.value;

    const c = await connect(d.id);
    expect(c).toMatchObject({ available: true, provider: "Example DNS", covers_email: true });
    const url = new URL(c.url);
    expect(`${url.origin}${url.pathname}`).toBe(
      "https://dcc.example-dns.com/manage/v2/domainTemplates/providers/shopsyard.com/services/website-email/apply",
    );
    const p = url.searchParams;
    expect(p.get("domain")).toBe(zone);
    expect(p.get("ip")).toBe("203.0.113.10");
    expect(p.get("target")).toBe(`stores.shops-${RUN}.test`);
    expect(p.get("verifyhost")).toBe("_shopsyard-verify");
    expect(p.get("verify")).toBe(verify);
    expect(p.get("dkim")).toBe("p=MIGfKEY");
    expect(p.get("mx")).toBe("feedback-smtp.us-east-1.amazonses.com");
    expect(p.get("spf")).toBe("v=spf1 include:amazonses.com ~all");
    expect(p.get("rsend")).toBe("send.forge.rmta.net");
    expect(p.get("redirect_uri")).toBe(
      `http://localhost:3000/admin/settings/domains?domain_connect=${d.id}`,
    );
    expect(p.get("state")).toBe(d.id);
    expect(p.get("key")).toBe("_dck1");
    // Providers check the signature of everything before &sig= with our public key.
    const signed = c.url.slice(c.url.indexOf("?") + 1, c.url.indexOf("&sig="));
    expect(
      verifySignature(
        "RSA-SHA256",
        Buffer.from(signed),
        publicKey,
        Buffer.from(p.get("sig")!, "base64"),
      ),
    ).toBe(true);
  });

  it("falls back to the website alone, then says the provider doesn't support us yet", async () => {
    const d = (await owner.get("/domains").expect(200)).body.data.find(
      (x: { hostname: string }) => x.hostname === zone,
    );
    supported.clear();
    supported.add("website");
    const c = await connect(d.id);
    expect(c).toMatchObject({ available: true, covers_email: false });
    const p = new URL(c.url).searchParams;
    expect(c.url).toContain("/services/website/apply?");
    expect(p.get("ip")).toBe("203.0.113.10");
    expect(p.has("dkim")).toBe(false);

    supported.clear();
    expect(await connect(d.id)).toEqual({
      available: false,
      provider: "Example DNS",
      url: null,
      covers_email: false,
    });
  });

  it("is off for deeper hostnames, unknown providers and unsafe provider addresses", async () => {
    supported.add("website");
    const sub = await add(`shop.${zone}`);
    expect((await connect(sub.id)).available).toBe(false);

    const other = `dc2-${RUN}.com`;
    const d = await add(other);
    expect(await connect(d.id)).toMatchObject({ available: false, provider: null });

    // The provider address comes from the merchant's DNS: never an internal one.
    for (const bad of ["127.0.0.1", "localhost:4000/x", "http://dc.example-dns.com", "api"]) {
      dnsTxt.set(`_domainconnect.${other}`, bad);
      fetched.length = 0;
      expect((await connect(d.id)).available).toBe(false);
      expect(fetched).toEqual([]);
    }
  });
});
