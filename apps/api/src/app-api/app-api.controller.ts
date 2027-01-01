import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { STOREFRONT_LINKS, type StorefrontLinks } from "@cartforge/server-kit/host";
import { Public } from "../auth/decorators";
import { RateLimitService } from "../auth/rate-limit.service";
import { AppException } from "../common/app-exception";
import { ApiZodBody } from "../common/openapi";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AppApiService } from "./app-api.service";
import { AppApiGuard, RequireAppScope, callerOf } from "./app-api.guard";
import { AppTokensService } from "./app-tokens.service";

const tokenBody = z.object({
  app_key: z.string().min(1).max(40),
  store_id: z.uuid(),
});

const idList = z
  .string()
  .transform((v) =>
    v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.uuid()).min(1).max(100));

const productsQuery = z.object({
  ids: idList.optional(),
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const inventoryQuery = z.object({ variant_ids: idList });
const customerQuery = z.object({ email: z.email().max(254) });

/**
 * The app API (docs/APPS.md §9, the app contract): what a store app may read or change in the
 * main system, with a token for one store. Release 1: the token swap, the store, products,
 * stock and customers. Only the main API serves it; an app's own container never does.
 */
@ApiTags("app-api")
@Public()
@Controller("app-api")
export class AppApiController {
  constructor(
    private readonly tokens: AppTokensService,
    private readonly api: AppApiService,
    private readonly limits: RateLimitService,
    @Inject(STOREFRONT_LINKS) private readonly links: StorefrontLinks,
  ) {}

  @Post("token")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(tokenBody, "The app and the store it wants a token for")
  @ApiOperation({
    summary: "Swap the app secret (Bearer) for a one-hour token for one store it is installed on",
  })
  async token(
    @Body(new ZodValidationPipe(tokenBody)) body: z.infer<typeof tokenBody>,
    @Req() req: Request,
  ) {
    await this.limits.hit(`app-api-token:${body.app_key}:${body.store_id}`, 60, 60);
    const header = req.get("authorization") ?? "";
    const secret = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    return { data: await this.tokens.issue(body.app_key, secret, body.store_id) };
  }

  @Get("store")
  @UseGuards(AppApiGuard)
  @RequireAppScope("store:read")
  @ApiOperation({ summary: "The store: name, currency, language, time zone, address" })
  async store(@Req() req: Request) {
    const { store_id } = callerOf(req);
    const store = await this.api.store(store_id);
    return { data: { ...store, url: await this.links.storefrontLink(store_id, "/") } };
  }

  @Get("products")
  @UseGuards(AppApiGuard)
  @RequireAppScope("products:read")
  @ApiOperation({ summary: "Products with their variants: by ids, or a page at a time" })
  async products(
    @Req() req: Request,
    @Query(new ZodValidationPipe(productsQuery)) q: z.infer<typeof productsQuery>,
  ) {
    const caller = callerOf(req);
    return this.api.products(caller.store_id, q, caller.scopes.has("inventory:read"));
  }

  @Get("products/:id")
  @UseGuards(AppApiGuard)
  @RequireAppScope("products:read")
  @ApiOperation({ summary: "One product with its variants" })
  async product(@Req() req: Request, @Param("id", new ParseUUIDPipe()) id: string) {
    const caller = callerOf(req);
    const { data } = await this.api.products(
      caller.store_id,
      { ids: [id], limit: 1 },
      caller.scopes.has("inventory:read"),
    );
    if (!data[0]) throw AppException.notFound("Product");
    return { data: data[0] };
  }

  @Get("inventory")
  @UseGuards(AppApiGuard)
  @RequireAppScope("inventory:read")
  @ApiOperation({ summary: "Stock of some variants, added up over the store's locations" })
  async inventory(
    @Req() req: Request,
    @Query(new ZodValidationPipe(inventoryQuery)) q: z.infer<typeof inventoryQuery>,
  ) {
    return { data: await this.api.inventory(callerOf(req).store_id, q.variant_ids) };
  }

  @Get("customers")
  @UseGuards(AppApiGuard)
  @RequireAppScope("customers:read")
  @ApiOperation({ summary: "The customer with this email, or 404" })
  async customerByEmail(
    @Req() req: Request,
    @Query(new ZodValidationPipe(customerQuery)) q: z.infer<typeof customerQuery>,
  ) {
    const found = await this.api.customer(callerOf(req).store_id, { email: q.email });
    if (!found) throw AppException.notFound("Customer");
    return { data: found };
  }

  @Get("customers/:id")
  @UseGuards(AppApiGuard)
  @RequireAppScope("customers:read")
  @ApiOperation({ summary: "One customer" })
  async customer(@Req() req: Request, @Param("id", new ParseUUIDPipe()) id: string) {
    const found = await this.api.customer(callerOf(req).store_id, { id });
    if (!found) throw AppException.notFound("Customer");
    return { data: found };
  }
}
