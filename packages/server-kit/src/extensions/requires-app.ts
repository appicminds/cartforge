import {
  applyDecorators,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { AppKey } from "@cartforge/types";
import { ExtensionsService } from "./extensions.service.js";

const REQUIRED_APP = "cf:requiredApp";

/**
 * Runs after the global guards (session, CSRF, store scope, permissions), so
 * `req.store` is set. Answers 404 APP_NOT_INSTALLED when the store hasn't the app.
 */
@Injectable()
export class AppInstalledGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly extensions: ExtensionsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<AppKey | undefined>(REQUIRED_APP, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!key) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    if (!req.store) throw new Error("@RequiresApp used on a route without store scope");
    await this.extensions.assertInstalled(req.store.store_id, key);
    return true;
  }
}

/** Admin endpoints of an app: the store must have it installed. */
export const RequiresApp = (key: AppKey) =>
  applyDecorators(SetMetadata(REQUIRED_APP, key), UseGuards(AppInstalledGuard));
