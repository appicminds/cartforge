import { Body, Controller, Get, Module, Put, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { PERMISSIONS, type SmsSettingsView } from "@cartforge/types";
import { smsSettingsSchema, type SmsSettingsInput } from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { ApiZodBody } from "../common/openapi";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { SMS_HTTP, SmsService, fetchSmsHttp } from "./sms.service";

/** Settings → SMS (POS-2 receipts by text message). */
@ApiTags("settings")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("settings/sms")
export class SmsSettingsController {
  constructor(private readonly sms: SmsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "The store's SMS provider (credentials are never returned)" })
  async get(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: SmsSettingsView | null; request_id: string }> {
    return { data: await this.sms.get(store.store_id), request_id: String(req.id) };
  }

  @Put()
  @RequirePermissions(PERMISSIONS.STORE_SETTINGS_WRITE)
  @ApiOperation({ summary: "Set the SMS provider; credentials are encrypted at rest" })
  @ApiZodBody(smsSettingsSchema)
  async save(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(smsSettingsSchema)) body: SmsSettingsInput,
    @Req() req: Request,
  ): Promise<{ data: SmsSettingsView; request_id: string }> {
    return {
      data: await this.sms.save(store.store_id, body, {
        user_id: auth.user_id,
        request_id: String(req.id),
      }),
      request_id: String(req.id),
    };
  }
}

@Module({
  controllers: [SmsSettingsController],
  providers: [SmsService, { provide: SMS_HTTP, useValue: fetchSmsHttp }],
  exports: [SmsService],
})
export class NotifyModule {}
