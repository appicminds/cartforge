import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  PERMISSIONS,
  type DetailResponse,
  type ListResponse,
  type PopupsDashboard,
  type SignupFormListItem,
  type SignupFormView,
  type SignupSubscriberView,
  type SignupTemplate,
} from "@cartforge/types";
import {
  popupsDashboardQuerySchema,
  signupFormCreateSchema,
  signupFormListQuerySchema,
  signupFormStatusSchema,
  signupFormUpdateSchema,
  signupSubscriberListQuerySchema,
  signupTemplatesQuerySchema,
  type PopupsDashboardQuery,
  type SignupFormCreateInput,
  type SignupFormListQuery,
  type SignupFormStatusInput,
  type SignupFormUpdateInput,
  type SignupSubscriberListQuery,
  type SignupTemplatesQuery,
} from "@cartforge/validation";
import { CurrentAuth, CurrentStore, RequirePermissions } from "@cartforge/server-kit/auth";
import { AppException } from "@cartforge/server-kit/errors";
import { ApiZodBody } from "@cartforge/server-kit/openapi";
import type { AuthContext, StoreContext } from "@cartforge/server-kit/request-context";
import { ZodValidationPipe } from "@cartforge/server-kit/zod-validation";
import { RequiresApp } from "@cartforge/server-kit/requires-app";
import { InvalidatesStorefront } from "@cartforge/server-kit/revalidation";
import { PopupsDashboardService } from "./popups-dashboard.service";
import { PopupsService, type PopupsActor } from "./popups.service";

const formUuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Form") });

const actor = (auth: AuthContext, store: StoreContext, req: Request): PopupsActor => ({
  store_id: store.store_id,
  user_id: auth.user_id,
  request_id: String(req.id),
});

/** Apps → Popups (docs/APPS.md §7). Only while the store has the app installed. */
@ApiTags("popups")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@RequiresApp("popups")
@InvalidatesStorefront()
@Controller("popups")
export class PopupsController {
  constructor(
    private readonly popups: PopupsService,
    private readonly dashboard: PopupsDashboardService,
  ) {}

  @Get("dashboard")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Dashboard: metrics against the period before, forms on, checklist" })
  async dashboardView(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(popupsDashboardQuerySchema)) query: PopupsDashboardQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<PopupsDashboard>> {
    return { data: await this.dashboard.get(store.store_id, query), request_id: String(req.id) };
  }

  @Get("templates")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "The Create form gallery for a goal: templates and Start from scratch" })
  async templates(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(signupTemplatesQuerySchema)) query: SignupTemplatesQuery,
    @Req() req: Request,
  ): Promise<DetailResponse<SignupTemplate[]>> {
    return {
      data: await this.popups.templates(store.store_id, query.goal),
      request_id: String(req.id),
    };
  }

  @Get("forms")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "Forms with their last 30 days' views, signups and rate" })
  async list(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(signupFormListQuerySchema)) query: SignupFormListQuery,
    @Req() req: Request,
  ): Promise<ListResponse<SignupFormListItem>> {
    return { ...(await this.popups.list(store.store_id, query)), request_id: String(req.id) };
  }

  @Post("forms")
  @RequirePermissions(PERMISSIONS.POPUPS_MANAGE)
  @ApiOperation({ summary: "New draft form from a template, or from scratch" })
  @ApiZodBody(signupFormCreateSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(signupFormCreateSchema)) body: SignupFormCreateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<SignupFormView>> {
    return {
      data: await this.popups.create(body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Get("forms/:id")
  @RequirePermissions(PERMISSIONS.STORE_READ)
  @ApiOperation({ summary: "One form, everything the designer shows" })
  async get(
    @CurrentStore() store: StoreContext,
    @Param("id", formUuid) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<SignupFormView>> {
    return { data: await this.popups.get(store.store_id, id), request_id: String(req.id) };
  }

  @Patch("forms/:id")
  @RequirePermissions(PERMISSIONS.POPUPS_MANAGE)
  @ApiOperation({ summary: "Change a form (only the parts sent)" })
  @ApiZodBody(signupFormUpdateSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", formUuid) id: string,
    @Body(new ZodValidationPipe(signupFormUpdateSchema)) body: SignupFormUpdateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<SignupFormView>> {
    return {
      data: await this.popups.update(id, body, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("forms/:id/status")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.POPUPS_MANAGE)
  @ApiOperation({ summary: "Turn a form on or off (on: within the plan's forms-on limit)" })
  @ApiZodBody(signupFormStatusSchema)
  async status(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", formUuid) id: string,
    @Body(new ZodValidationPipe(signupFormStatusSchema)) body: SignupFormStatusInput,
    @Req() req: Request,
  ): Promise<DetailResponse<SignupFormView>> {
    return {
      data: await this.popups.setStatus(id, body.status, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Post("forms/:id/duplicate")
  @RequirePermissions(PERMISSIONS.POPUPS_MANAGE)
  @ApiOperation({ summary: "Copy a form as a new draft" })
  async duplicate(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", formUuid) id: string,
    @Req() req: Request,
  ): Promise<DetailResponse<SignupFormView>> {
    return {
      data: await this.popups.duplicate(id, actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete("forms/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions(PERMISSIONS.POPUPS_MANAGE)
  @ApiOperation({ summary: "Delete a form (its subscribers stay)" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", formUuid) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.popups.remove(id, actor(auth, store, req));
  }

  @Get("subscribers")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_READ)
  @ApiOperation({ summary: "Everyone who signed up through a form" })
  async subscribers(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(signupSubscriberListQuerySchema)) query: SignupSubscriberListQuery,
    @Req() req: Request,
  ): Promise<ListResponse<SignupSubscriberView>> {
    return {
      ...(await this.popups.subscribers(store.store_id, query)),
      request_id: String(req.id),
    };
  }

  @Get("subscribers.csv")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_READ)
  @ApiOperation({ summary: "Subscribers matching the filters, as CSV" })
  async subscribersCsv(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(signupSubscriberListQuerySchema)) query: SignupSubscriberListQuery,
    @Res() res: Response,
  ) {
    const csv = await this.popups.subscribersCsv(store.store_id, query);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="subscribers_${day}.csv"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(csv);
  }
}
