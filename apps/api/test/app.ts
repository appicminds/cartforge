import "reflect-metadata";
import type { AddressInfo } from "node:net";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { SEED_PASSWORD } from "@cartforge/database/seed";
import { appModeFromEnv, type AppMode } from "../src/app-split/app-mode";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";
import { Mailer } from "../src/mail/mailer";
import { RedisService } from "../src/redis/redis.service";
import { applyTestEnv, appLoginUrl } from "./test-env";

// Env is read when the app module is instantiated, not at import time.
applyTestEnv();

/**
 * `overrides`: swap providers (e.g. a fake DNS resolver) for one test file.
 * `mode`: how the API runs (default `all`: every app, as in dev); see app-split/app-mode.ts.
 */
export async function createTestApp(
  overrides: { provide: unknown; useValue: unknown }[] = [],
  mode?: AppMode,
): Promise<INestApplication> {
  const apart = process.env.TEST_APPS_APART?.trim();
  if (apart && !mode) return createApartTestApp(apart, overrides);
  return createOneTestApp(overrides, mode);
}

/**
 * TEST_APPS_APART=popups: as on the server. The app runs in its own API (APP_ONLY), signed in
 * to the database with its own login (app_popups), and the returned main API passes its routes
 * on to it. The app's own tests run unchanged against it (plan: "Each app's own database
 * schema and login"), so a right its login lacks fails them.
 */
async function createApartTestApp(
  key: string,
  overrides: { provide: unknown; useValue: unknown }[],
): Promise<INestApplication> {
  const mainUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = appLoginUrl(key);
  let own: INestApplication;
  try {
    own = await createOneTestApp(overrides, appModeFromEnv({ APP_ONLY: key }));
  } finally {
    process.env.DATABASE_URL = mainUrl;
  }
  await own.listen(0, "127.0.0.1");
  const port = (own.getHttpServer().address() as AddressInfo).port;
  const name = `${key.toUpperCase().replace(/-/g, "_")}_URL`;
  // One mail sender for both, as a test spies on the one the main API hands out.
  const main = await createOneTestApp(
    [...overrides, { provide: Mailer, useValue: own.get(Mailer) }],
    appModeFromEnv({ EXTERNAL_APPS: key, [name]: `http://127.0.0.1:${port}` }),
  );
  // A test that reaches into a service gets the app's own when the main API has none.
  const get = main.get.bind(main) as (t: unknown, o?: unknown) => unknown;
  (main as { get: unknown }).get = (token: unknown, options?: unknown) => {
    try {
      return get(token, options);
    } catch {
      return (own.get.bind(own) as (t: unknown, o?: unknown) => unknown)(token, options);
    }
  };
  const close = main.close.bind(main);
  main.close = async () => {
    await own.close();
    await close();
  };
  return main;
}

async function createOneTestApp(
  overrides: { provide: unknown; useValue: unknown }[],
  mode?: AppMode,
): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule.register(mode)] });
  for (const o of overrides) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  configureApp(app);
  await app.init();
  // Login rate-limit counters must not leak between test files.
  await app.get(RedisService).flushdb();
  return app;
}

export interface Session {
  cookies: string[];
  csrf: string;
}

export async function login(
  app: INestApplication,
  email: string,
  password = SEED_PASSWORD,
): Promise<Session> {
  const res = await request(app.getHttpServer())
    .post("/api/v1/auth/login")
    .send({ email, password })
    .expect(200);
  const cookies = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  const csrfCookie = cookies.find((c) => c.startsWith("cf_csrf="));
  if (!csrfCookie) throw new Error("no csrf cookie");
  return {
    cookies: cookies.map((c) => c.split(";")[0]!),
    csrf: csrfCookie.split(";")[0]!.split("=")[1]!,
  };
}

/** Tiny request helper bound to a session + store scope. */
export function api(app: INestApplication, s: Session, storeId: string) {
  const srv = () => request(app.getHttpServer());
  const scoped = (r: request.Test) => r.set("Cookie", s.cookies).set("X-Store-Id", storeId);
  const unsafe = (r: request.Test) => scoped(r).set("X-CSRF-Token", s.csrf);
  return {
    get: (path: string) => scoped(srv().get(`/api/v1${path}`)),
    post: (path: string, body?: object) => unsafe(srv().post(`/api/v1${path}`)).send(body ?? {}),
    patch: (path: string, body: object) => unsafe(srv().patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => unsafe(srv().put(`/api/v1${path}`)).send(body),
    delete: (path: string) => unsafe(srv().delete(`/api/v1${path}`)),
  };
}

/** Unique tag per test run so tests never depend on an empty database. */
export const RUN = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
