import {
  Global,
  Inject,
  Injectable,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { PrismaClient } from "@cartforge/database";
import { API_ENV, type ApiEnv } from "../config/env";

/**
 * The database URL with PostgreSQL's `statement_timeout` set for every connection (through the
 * `options` parameter), unless `ms` is 0 or the URL already sets its own `options`.
 */
export function withStatementTimeout(databaseUrl: string, ms: number): string {
  if (ms <= 0) return databaseUrl;
  const url = new URL(databaseUrl);
  if (url.searchParams.has("options")) return databaseUrl;
  url.searchParams.set("options", `-c statement_timeout=${ms}`);
  return url.toString();
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(API_ENV) env: ApiEnv) {
    super({
      datasources: {
        db: { url: withStatementTimeout(env.DATABASE_URL, env.DB_STATEMENT_TIMEOUT_MS) },
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
