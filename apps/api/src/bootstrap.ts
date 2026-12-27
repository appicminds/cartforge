import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { ALL_APPS, APP_MODE, type AppMode } from "./app-split/app-mode";
import { appRouting } from "./app-split/app-routing";
import type { ApiEnv } from "./config/env";
import { API_ENV } from "./config/env";

export const API_PREFIX = "api/v1";

/** The mode AppModule.register was given; `all` for a module built without it. */
function appMode(app: INestApplication): AppMode {
  try {
    return app.get<AppMode>(APP_MODE, { strict: false });
  } catch {
    return ALL_APPS;
  }
}

/** Shared app configuration for main.ts and integration tests. */
export function configureApp(app: INestApplication): INestApplication {
  const env = app.get<ApiEnv>(API_ENV);
  app.useLogger(app.get(Logger));
  // First, before anything reads the request: apps that run apart (app-split/app-routing.ts).
  const routing = appRouting(appMode(app));
  if (routing) app.use(routing);
  app.setGlobalPrefix(API_PREFIX);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cookieParser());
  // Saving a product with many variants (up to 2,048) can exceed the 100 KB default.
  (app as NestExpressApplication).useBodyParser("json", { limit: "4mb" });
  app.enableCors({ origin: env.ADMIN_ORIGIN, credentials: true });
  app.enableShutdownHooks();

  const http = app.getHttpAdapter().getInstance() as {
    set: (k: string, v: unknown) => void;
    disable: (k: string) => void;
  };
  http.disable("x-powered-by");
  // Behind Caddy/Next proxy: trust the first hop for req.ip.
  http.set("trust proxy", 1);

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("ShopsYard API")
      .setVersion("v1")
      .setDescription(
        "Admin REST API. Cookie session auth; state-changing requests require X-CSRF-Token. " +
          "Store-scoped endpoints require X-Store-Id. Errors: { error: { code, message, fields? }, request_id }.",
      )
      .addCookieAuth("cf_session")
      .build(),
  );
  SwaggerModule.setup("api/docs", app, doc, { jsonDocumentUrl: "api/docs/openapi.json" });
  return app;
}
