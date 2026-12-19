import { Controller, Get, Param, Query, Req } from "@nestjs/common";
import { ApiCookieAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { z } from "zod";
import { PERMISSIONS } from "@cartforge/types";
import { CurrentStore, RequirePermissions } from "../auth/decorators";
import { AppException } from "../common/app-exception";
import type { StoreContext } from "../common/request-context";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { PrismaService } from "../prisma/prisma.service";
import {
  category,
  searchCategories,
  suggestCategories,
  taxonomyVersion,
  type TaxonomyAttribute,
  type TaxonomyCategory,
} from "./taxonomy";

const searchQuery = z.object({ q: z.string().trim().max(100).default("") });
const suggestQuery = z.object({ text: z.string().trim().max(500).default("") });
const valuesQuery = z.object({ name: z.string().trim().min(1).max(60) });

/**
 * Product categories and the options that fit them (Shopify's Standard Product Taxonomy),
 * for the product page's Category field and the variant option suggestions.
 */
@ApiTags("taxonomy")
@ApiCookieAuth()
@ApiHeader({ name: "X-Store-Id", required: true, description: "Store scope (UUID)" })
@Controller("taxonomy")
export class TaxonomyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("categories")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Search product categories by name (q)" })
  search(
    @Query(new ZodValidationPipe(searchQuery)) q: z.infer<typeof searchQuery>,
    @Req() req: Request,
  ): { data: TaxonomyCategory[]; version: string; request_id: string } {
    return { data: searchCategories(q.q), version: taxonomyVersion(), request_id: String(req.id) };
  }

  @Get("suggest")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Likely categories for a product, from its title (text)" })
  suggest(
    @Query(new ZodValidationPipe(suggestQuery)) q: z.infer<typeof suggestQuery>,
    @Req() req: Request,
  ): { data: TaxonomyCategory[]; request_id: string } {
    return { data: suggestCategories(q.text), request_id: String(req.id) };
  }

  @Get("categories/:id")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "A category with the attributes (and values) that fit it" })
  one(
    @Param("id") id: string,
    @Req() req: Request,
  ): { data: TaxonomyCategory & { attributes: TaxonomyAttribute[] }; request_id: string } {
    const c = /^[a-z]{2}(-\d+)*$/.test(id) ? category(id) : null;
    if (!c) throw AppException.notFound("Category");
    return { data: c, request_id: String(req.id) };
  }

  @Get("option-values")
  @RequirePermissions(PERMISSIONS.PRODUCTS_READ)
  @ApiOperation({ summary: "Values this store already uses for an option name (most used first)" })
  async optionValues(
    @CurrentStore() store: StoreContext,
    @Query(new ZodValidationPipe(valuesQuery)) q: z.infer<typeof valuesQuery>,
    @Req() req: Request,
  ): Promise<{ data: string[]; swatches: Record<string, string>; request_id: string }> {
    // With the colour the store last picked for each value, so a custom colour is reused.
    const rows = await this.prisma.$queryRaw<{ value: string; swatch: string | null }[]>`
      SELECT v.value,
             (array_agg(v.swatch ORDER BY v.created_at DESC) FILTER (WHERE v.swatch IS NOT NULL))[1] AS swatch
        FROM product_option_values v
        JOIN product_options o ON o.id = v.option_id
       WHERE o.store_id = ${store.store_id}::uuid AND lower(o.name) = lower(${q.name})
       GROUP BY v.value
       ORDER BY count(*) DESC, min(v.position), v.value
       LIMIT 100`;
    const swatches: Record<string, string> = {};
    for (const r of rows) if (r.swatch) swatches[r.value] = r.swatch;
    return { data: rows.map((r) => r.value), swatches, request_id: String(req.id) };
  }
}
