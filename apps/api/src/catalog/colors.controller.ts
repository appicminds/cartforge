import { InvalidatesStorefront } from "../storefront/revalidation";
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
  Req,
} from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { PERMISSIONS, type DetailResponse, type StoreColorView } from "@cartforge/types";
import {
  storeColorSchema,
  storeColorUpdateSchema,
  type StoreColorInput,
  type StoreColorUpdateInput,
} from "@cartforge/validation";
import { ApiZodBody } from "../common/openapi";
import { CurrentAuth, CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import type { AuthContext, StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { ColorsService } from "./colors.service";
import type { CatalogActor } from "./categories.service";

const uuid = new ParseUUIDPipe({ exceptionFactory: () => AppException.notFound("Color") });

@ApiTags("colors")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@InvalidatesStorefront()
@Controller("colors")
export class ColorsController {
  constructor(private readonly colors: ColorsService) {}

  private actor(auth: AuthContext, store: StoreContext, req: Request): CatalogActor {
    return { store_id: store.store_id, user_id: auth.user_id, request_id: String(req.id) };
  }

  @Get()
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "The store's color library, by name, with how many products use each" })
  async list(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
  ): Promise<{ data: StoreColorView[]; request_id: string }> {
    return { data: await this.colors.list(store.store_id), request_id: String(req.id) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Add a color; products with a value by that name take its swatch" })
  @ApiZodBody(storeColorSchema)
  async create(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Body(new ZodValidationPipe(storeColorSchema)) body: StoreColorInput,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreColorView>> {
    return {
      data: await this.colors.create(body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Rename or recolor a color on every product, or set its base colors" })
  @ApiZodBody(storeColorUpdateSchema)
  async update(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(storeColorUpdateSchema)) body: StoreColorUpdateInput,
    @Req() req: Request,
  ): Promise<DetailResponse<StoreColorView>> {
    return {
      data: await this.colors.update(id, body, this.actor(auth, store, req)),
      request_id: String(req.id),
    };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTS_WRITE)
  @ApiOperation({ summary: "Remove a color from the library (products keep it)" })
  async remove(
    @CurrentAuth() auth: AuthContext,
    @CurrentStore() store: StoreContext,
    @Param("id", uuid) id: string,
    @Req() req: Request,
  ): Promise<{ data: { id: string; deleted: true }; request_id: string }> {
    await this.colors.remove(id, this.actor(auth, store, req));
    return { data: { id, deleted: true }, request_id: String(req.id) };
  }
}
