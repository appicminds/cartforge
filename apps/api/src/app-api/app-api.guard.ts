import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { ERROR_CODES, type AppScope } from "@cartforge/types";
import { RateLimitService } from "../auth/rate-limit.service";
import { AppException } from "../common/app-exception";
import { AppTokensService, type AppCaller } from "./app-tokens.service";

const APP_SCOPE = "app_api_scope";
/** Calls one app may make for one store per minute. */
export const APP_API_CALLS_PER_MINUTE = 600;

/** The scope an app API route needs. Every route names one. */
export const RequireAppScope = (scope: AppScope) => SetMetadata(APP_SCOPE, scope);

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by AppApiGuard on app API routes. */
      app_caller?: AppCaller;
    }
  }
}

/**
 * Checks the app token (Authorization: Bearer sya_…) and the route's scope, and limits each
 * app to APP_API_CALLS_PER_MINUTE per store, counted in Redis so every server shares the count.
 */
@Injectable()
export class AppApiGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AppTokensService,
    private readonly limits: RateLimitService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const scope = this.reflector.get<AppScope | undefined>(APP_SCOPE, ctx.getHandler());
    if (!scope) throw AppException.forbidden();
    const header = req.get("authorization") ?? "";
    const caller = header.startsWith("Bearer ")
      ? await this.tokens.resolve(header.slice(7).trim())
      : null;
    if (!caller)
      throw new AppException(
        ERROR_CODES.UNAUTHENTICATED,
        "A valid app token is required.",
        HttpStatus.UNAUTHORIZED,
      );
    if (!caller.scopes.has(scope))
      throw AppException.forbidden(`This app's token doesn't allow ${scope}.`);
    await this.limits.hit(
      `app-api:${caller.app_key}:${caller.store_id}`,
      APP_API_CALLS_PER_MINUTE,
      60,
    );
    req.app_caller = caller;
    return true;
  }
}

/** The caller the guard resolved. */
export function callerOf(req: Request): AppCaller {
  if (!req.app_caller) throw AppException.unauthenticated();
  return req.app_caller;
}
