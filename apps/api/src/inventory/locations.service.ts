import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, storeScoped, type InventoryLocation } from "@cartforge/database";
import {
  CATALOG_ERROR_CODES,
  type InventoryLocationSummary,
  type LocationAddressView,
  type LocationLevel,
} from "@cartforge/types";
import type { LocationCreate, LocationUpdate } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import { InventoryService, type InventoryActor } from "./inventory.service";

type Tx = Prisma.TransactionClient;

/** More than enough for any shop chain we serve today; keeps lists and selectors sane. */
export const MAX_LOCATIONS = 50;

/**
 * Stock locations (POS-0, docs/POS.md): the default location (online orders take stock
 * from it) plus shops and warehouses. Locations are archived, never deleted, because
 * the stock ledger points at them.
 */
@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  async list(storeId: string, includeArchived: boolean): Promise<InventoryLocationSummary[]> {
    // Stores from before inventory existed get their default location here.
    await this.inventory.defaultLocation(this.prisma, storeId);
    const locations = await this.prisma.inventoryLocation.findMany({
      where: storeScoped(storeId, includeArchived ? {} : { status: "active" as const }),
      orderBy: [{ is_default: "desc" }, { status: "asc" }, { name: "asc" }],
    });
    const units = await this.unitsOnHand(
      storeId,
      locations.map((l) => l.id),
    );
    return locations.map((l) => this.view(l, units.get(l.id) ?? 0));
  }

  async get(storeId: string, id: string): Promise<InventoryLocationSummary> {
    const loc = await this.find(this.prisma, storeId, id);
    const units = await this.unitsOnHand(storeId, [id]);
    return this.view(loc, units.get(id) ?? 0);
  }

  async create(input: LocationCreate, actor: InventoryActor): Promise<InventoryLocationSummary> {
    const created = await this.prisma.$transaction(async (tx) => {
      await this.inventory.defaultLocation(tx, actor.store_id);
      const count = await tx.inventoryLocation.count({
        where: storeScoped(actor.store_id, { status: "active" as const }),
      });
      if (count >= MAX_LOCATIONS) {
        throw AppException.validation(
          [{ path: "name", message: `Up to ${MAX_LOCATIONS} locations.`, code: "too_many" }],
          `A store can have up to ${MAX_LOCATIONS} active locations.`,
        );
      }
      await this.assertNameFree(tx, actor.store_id, input.name);
      const loc = await this.withNameGuard(() =>
        tx.inventoryLocation.create({
          data: {
            store_id: actor.store_id,
            name: input.name,
            kind: input.kind,
            code: input.code ?? null,
            address: input.address ?? Prisma.DbNull,
          },
        }),
      );
      await this.audit.recordIn(tx, {
        action: "location.created",
        resource_type: "inventory_location",
        resource_id: loc.id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: loc.name, kind: loc.kind },
        request_id: actor.request_id,
      });
      return loc;
    });
    return this.view(created, 0);
  }

  async update(
    id: string,
    input: LocationUpdate,
    actor: InventoryActor,
  ): Promise<InventoryLocationSummary> {
    await this.prisma.$transaction(async (tx) => {
      const loc = await this.find(tx, actor.store_id, id);
      if (loc.status === "archived") throw this.archived();
      if (input.name !== undefined && input.name.toLowerCase() !== loc.name.toLowerCase()) {
        await this.assertNameFree(tx, actor.store_id, input.name, id);
      }
      const data: Prisma.InventoryLocationUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.kind !== undefined) data.kind = input.kind;
      if (input.code !== undefined) data.code = input.code ?? null;
      if (input.address !== undefined) data.address = input.address ?? Prisma.DbNull;
      await this.withNameGuard(() => tx.inventoryLocation.update({ where: { id }, data }));
      await this.audit.recordIn(tx, {
        action: "location.updated",
        resource_type: "inventory_location",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { fields: Object.keys(data) },
        request_id: actor.request_id,
      });
    });
    return this.get(actor.store_id, id);
  }

  async archive(id: string, actor: InventoryActor): Promise<InventoryLocationSummary> {
    await this.prisma.$transaction(async (tx) => {
      const loc = await this.find(tx, actor.store_id, id);
      if (loc.status === "archived") return;
      if (loc.is_default) {
        throw new AppException(
          CATALOG_ERROR_CODES.LOCATION_IS_DEFAULT,
          "Online orders take stock from this location. Make another location the default first.",
          HttpStatus.CONFLICT,
        );
      }
      // Lock the location's levels so no stock can arrive while we check.
      const held = await tx.$queryRaw<{ n: bigint }[]>`
        SELECT count(*)::bigint AS n FROM (
          SELECT 1 FROM inventory_levels
          WHERE location_id = ${id}::uuid AND (on_hand <> 0 OR reserved <> 0)
          FOR UPDATE) x`;
      if (Number(held[0]?.n ?? 0) > 0) {
        throw new AppException(
          CATALOG_ERROR_CODES.LOCATION_HAS_STOCK,
          "This location still has stock. Transfer it to another location first.",
          HttpStatus.CONFLICT,
        );
      }
      const registers = await tx.posRegister.count({
        where: storeScoped(actor.store_id, { location_id: id, status: "active" as const }),
      });
      if (registers > 0) {
        throw AppException.conflict(
          "Registers still sell from this location. Archive or move them first.",
        );
      }
      await tx.inventoryLocation.update({ where: { id }, data: { status: "archived" } });
      await this.audit.recordIn(tx, {
        action: "location.archived",
        resource_type: "inventory_location",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: loc.name },
        request_id: actor.request_id,
      });
    });
    return this.get(actor.store_id, id);
  }

  async restore(id: string, actor: InventoryActor): Promise<InventoryLocationSummary> {
    await this.prisma.$transaction(async (tx) => {
      const loc = await this.find(tx, actor.store_id, id);
      if (loc.status === "active") return;
      await this.assertNameFree(tx, actor.store_id, loc.name, id);
      await this.withNameGuard(() =>
        tx.inventoryLocation.update({ where: { id }, data: { status: "active" } }),
      );
      await this.audit.recordIn(tx, {
        action: "location.restored",
        resource_type: "inventory_location",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: loc.name },
        request_id: actor.request_id,
      });
    });
    return this.get(actor.store_id, id);
  }

  /** Online orders take stock from the default location from now on. */
  async makeDefault(id: string, actor: InventoryActor): Promise<InventoryLocationSummary> {
    await this.prisma.$transaction(async (tx) => {
      const loc = await this.find(tx, actor.store_id, id);
      if (loc.status === "archived") throw this.archived();
      if (loc.is_default) return;
      const previous = await this.inventory.defaultLocation(tx, actor.store_id);
      // One statement each: the partial unique index allows one default per store.
      await tx.inventoryLocation.update({
        where: { id: previous.id },
        data: { is_default: false },
      });
      await tx.inventoryLocation.update({ where: { id }, data: { is_default: true } });
      await this.audit.recordIn(tx, {
        action: "location.default_changed",
        resource_type: "inventory_location",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { from: previous.id, to: id },
        request_id: actor.request_id,
      });
    });
    return this.get(actor.store_id, id);
  }

  /** One variant's stock at every active location (product page, transfer dialog). */
  async levels(storeId: string, variantId: string): Promise<LocationLevel[]> {
    const variant = await this.prisma.productVariant.findFirst({
      where: storeScoped(storeId, { id: variantId, deleted_at: null }),
      select: { id: true },
    });
    if (!variant) {
      throw new AppException(
        CATALOG_ERROR_CODES.VARIANT_NOT_FOUND,
        "Variant not found.",
        HttpStatus.NOT_FOUND,
      );
    }
    await this.inventory.defaultLocation(this.prisma, storeId);
    const rows = await this.prisma.$queryRaw<
      {
        location_id: string;
        location_name: string;
        kind: "shop" | "warehouse";
        is_default: boolean;
        on_hand: number;
        reserved: number;
      }[]
    >`
      SELECT loc.id AS location_id, loc.name AS location_name, loc.kind::text AS kind, loc.is_default,
             COALESCE(l.on_hand, 0) AS on_hand, COALESCE(l.reserved, 0) AS reserved
      FROM inventory_locations loc
      LEFT JOIN inventory_levels l ON l.location_id = loc.id AND l.variant_id = ${variantId}::uuid
      WHERE loc.store_id = ${storeId}::uuid AND loc.status = 'active'
      ORDER BY loc.is_default DESC, loc.name ASC`;
    return rows.map((r) => ({ ...r, available: r.on_hand - r.reserved }));
  }

  // ───────────── Helpers ─────────────

  /** Active location in the store, or LOCATION_NOT_FOUND. Used by inventory and transfers too. */
  async findActive(client: Pick<Tx, "inventoryLocation">, storeId: string, id: string) {
    const loc = await this.find(client, storeId, id);
    if (loc.status === "archived") throw this.archived();
    return loc;
  }

  private async find(
    client: Pick<Tx, "inventoryLocation">,
    storeId: string,
    id: string,
  ): Promise<InventoryLocation> {
    const loc = await client.inventoryLocation.findFirst({ where: storeScoped(storeId, { id }) });
    if (!loc) throw LocationsService.notFound();
    return loc;
  }

  private async assertNameFree(tx: Tx, storeId: string, name: string, exceptId?: string) {
    const clash = await tx.inventoryLocation.findFirst({
      where: storeScoped(storeId, {
        status: "active" as const,
        name: { equals: name, mode: "insensitive" as const },
        ...(exceptId && { id: { not: exceptId } }),
      }),
      select: { id: true },
    });
    if (clash) throw this.nameTaken();
  }

  /** The unique index is the real guard when two requests race. */
  private async withNameGuard<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw this.nameTaken();
      }
      throw err;
    }
  }

  private async unitsOnHand(storeId: string, ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.$queryRaw<{ location_id: string; units: bigint }[]>`
      SELECT l.location_id, COALESCE(SUM(l.on_hand), 0)::bigint AS units
      FROM inventory_levels l
      JOIN product_variants v ON v.id = l.variant_id AND v.deleted_at IS NULL AND v.inventory_tracking
      WHERE l.store_id = ${storeId}::uuid AND l.location_id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      GROUP BY l.location_id`;
    return new Map(rows.map((r) => [r.location_id, Number(r.units)]));
  }

  private view(l: InventoryLocation, units: number): InventoryLocationSummary {
    return {
      id: l.id,
      name: l.name,
      kind: l.kind,
      code: l.code,
      address: (l.address as LocationAddressView | null) ?? null,
      is_default: l.is_default,
      status: l.status,
      units_on_hand: units,
      created_at: l.created_at.toISOString(),
      updated_at: l.updated_at.toISOString(),
    };
  }

  static notFound() {
    return new AppException(
      CATALOG_ERROR_CODES.LOCATION_NOT_FOUND,
      "Location not found.",
      HttpStatus.NOT_FOUND,
    );
  }

  private archived() {
    return new AppException(
      CATALOG_ERROR_CODES.LOCATION_ARCHIVED,
      "This location is archived. Restore it first.",
      HttpStatus.CONFLICT,
    );
  }

  private nameTaken() {
    return new AppException(
      CATALOG_ERROR_CODES.LOCATION_NAME_TAKEN,
      "Another location already has this name.",
      HttpStatus.CONFLICT,
      [{ path: "name", message: "Another location already has this name.", code: "taken" }],
    );
  }
}
