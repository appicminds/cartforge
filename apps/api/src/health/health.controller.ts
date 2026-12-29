import { Controller, Get, HttpStatus, Inject, Module, Res } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Public } from "../auth/decorators";
import { API_ENV, type ApiEnv } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { ALL_APPS, APP_MODE, type AppMode, type ExternalApp } from "../app-split/app-mode";

type Check = { status: "ok" | "error"; latency_ms: number };

async function timed(fn: () => Promise<unknown>): Promise<Check> {
  const start = Date.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2000)),
    ]);
    return { status: "ok", latency_ms: Date.now() - start };
  } catch {
    return { status: "error", latency_ms: Date.now() - start };
  }
}

/**
 * What the main API last heard from an app running in its own container, with the database
 * login it signs in with (app_popups once it has its own; docs/DEPLOY-SERVER.md).
 */
type AppHealth = { status: "ok" | "down"; commit: string | null; db_login: string | null };

/** The user name in a database URL, never its password. */
function loginOf(url: string): string | null {
  try {
    return decodeURIComponent(new URL(url).username) || null;
  } catch {
    return null;
  }
}

const APP_HEALTH_TIMEOUT_MS = 1_500;

async function fetchAppHealth(app: ExternalApp): Promise<AppHealth> {
  try {
    const res = await fetch(`${app.url}/api/v1/health`, {
      signal: AbortSignal.timeout(APP_HEALTH_TIMEOUT_MS),
    });
    if (!res.ok) return { status: "down", commit: null, db_login: null };
    const body = (await res.json()) as { commit?: unknown; db_login?: unknown };
    return {
      status: "ok",
      commit: typeof body.commit === "string" ? body.commit : null,
      db_login: typeof body.db_login === "string" ? body.db_login : null,
    };
  } catch {
    return { status: "down", commit: null, db_login: null };
  }
}

@ApiTags("health")
@Controller("health")
export class HealthController {
  private appHealth: Promise<Record<string, AppHealth>> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly moduleRef: ModuleRef,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private mode(): AppMode {
    try {
      return this.moduleRef.get<AppMode>(APP_MODE, { strict: false });
    } catch {
      return ALL_APPS;
    }
  }

  /**
   * The apps this API passes on to their own containers, each with the commit its image was
   * built from: an app's image is only rebuilt when the app changed, so the server check
   * (images.yml) reads the app's commit here. Calls at the same time share one round of
   * asking, so a burst of health checks can't flood the apps; an app that doesn't answer in
   * 1.5 s reads "down".
   */
  private externalApps(external: ExternalApp[]): Promise<Record<string, AppHealth>> {
    this.appHealth ??= Promise.all(
      external.map(async (a) => [a.key, await fetchAppHealth(a)] as const),
    )
      .then((pairs) => Object.fromEntries(pairs) as Record<string, AppHealth>)
      .finally(() => {
        this.appHealth = null;
      });
    return this.appHealth;
  }

  @Public()
  @Get()
  @ApiOperation({ summary: "Liveness: the API process is up." })
  async live() {
    const mode = this.mode();
    return {
      status: "ok",
      service: mode.kind === "only" ? `app-${mode.key}` : "api",
      version: process.env.npm_package_version ?? "0.0.0",
      // The commit the running server image was built from (set when the image is built).
      commit: process.env.SHOPSYARD_COMMIT || null,
      ...(mode.kind === "only" ? { db_login: loginOf(this.env.DATABASE_URL) } : {}),
      ...(mode.kind === "main" ? { apps: await this.externalApps(mode.external) } : {}),
    };
  }

  @Public()
  @Get("ready")
  @ApiOperation({ summary: "Readiness: database and Redis are reachable." })
  async ready(@Res({ passthrough: true }) res: Response) {
    const [database, redis] = await Promise.all([
      timed(() => this.prisma.$queryRaw`SELECT 1`),
      timed(() => this.redis.ping()),
    ]);
    const ok = database.status === "ok" && redis.status === "ok";
    res.status(ok ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? "ok" : "degraded", checks: { database, redis } };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
