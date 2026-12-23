import { Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import { CATALOG_ERROR_CODES, type LocationView } from "@cartforge/types";
import { MAX_LOCATIONS, type LocationCreate, type LocationUpdate } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import { InventoryService } from "./inventory.service";

export interface LocationActor {
  store_id: string;
  user_id: string;
  request_id?: string;
}

const nameTaken = () =>
  AppException.conflict("Another location already has this name.", [
    { path: "name", message: "Another location already has this name.", code: "taken" },
  ]);

const isNameViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/**
 * Places stock is kept (Shopify's Settings → Locations). One is the main location:
 * new variants' stock, imports and returns go there, and online orders take stock
 * from it first, then from the other locations that fulfil online orders.
 */
@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  async list(storeId: string): Promise<LocationView[]> {
    await this.inventory.defaultLocation(this.prisma, storeId);
    const [rows, sums] = await Promise.all([
      this.prisma.inventoryLocation.findMany({
        where: { store_id: storeId },
        orderBy: [{ is_default: "desc" }, { status: "asc" }, { created_at: "asc" }],
      }),
      this.prisma.inventoryLevel.groupBy({
        by: ["location_id"],
        where: { store_id: storeId, variant: { deleted_at: null, product: { deleted_at: null } } },
        _sum: { on_hand: true },
      }),
    ]);
    const onHand = new Map(sums.map((s) => [s.location_id, s._sum.on_hand ?? 0]));
    return rows.map((l) => ({
      id: l.id,
      name: l.name,
      is_default: l.is_default,
      status: l.status,
      address1: l.address1,
      city: l.city,
      country_code: l.country_code,
      fulfills_online_orders: l.fulfills_online_orders,
      on_hand: onHand.get(l.id) ?? 0,
      created_at: l.created_at.toISOString(),
    }));
  }

  async create(input: LocationCreate, actor: LocationActor): Promise<LocationView> {
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        await this.inventory.defaultLocation(tx, actor.store_id);
        const count = await tx.inventoryLocation.count({ where: { store_id: actor.store_id } });
        if (count >= MAX_LOCATIONS)
          throw AppException.validation([
            {
              path: "name",
              message: `A store can have up to ${MAX_LOCATIONS} locations.`,
              code: "too_many",
            },
          ]);
        const loc = await tx.inventoryLocation.create({
          data: { store_id: actor.store_id, ...input },
        });
        await this.audit.recordIn(tx, {
          action: "location.created",
          resource_type: "location",
          resource_id: loc.id,
          store_id: actor.store_id,
          actor_user_id: actor.user_id,
          metadata: { name: loc.name },
          request_id: actor.request_id,
        });
        return loc.id;
      });
      return this.one(actor.store_id, id);
    } catch (err) {
      if (isNameViolation(err)) throw nameTaken();
      throw err;
    }
  }

  async update(id: string, input: LocationUpdate, actor: LocationActor): Promise<LocationView> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM inventory_locations WHERE id = ${id}::uuid AND store_id = ${actor.store_id}::uuid FOR UPDATE`;
        if (!rows.length) throw AppException.notFound("Location");
        const loc = await tx.inventoryLocation.findUniqueOrThrow({ where: { id } });
        const archiving = input.status === "archived" && loc.status !== "archived";

        if (archiving) {
          if (loc.is_default)
            throw AppException.conflict(
              "Make another location the main one before deactivating this one.",
              [{ path: "status", message: "This is the main location.", code: "default" }],
              CATALOG_ERROR_CODES.LOCATION_IN_USE,
            );
          const held = await tx.inventoryLevel.aggregate({
            where: {
              location_id: id,
              variant: { deleted_at: null, product: { deleted_at: null } },
            },
            _sum: { on_hand: true, reserved: true },
          });
          const units = (held._sum.on_hand ?? 0) + (held._sum.reserved ?? 0);
          if (units > 0)
            throw AppException.conflict(
              `This location still has ${units} unit${units === 1 ? "" : "s"} of stock. Move or adjust it to 0 first.`,
              [{ path: "status", message: "The location still has stock.", code: "has_stock" }],
              CATALOG_ERROR_CODES.LOCATION_IN_USE,
            );
        }
        if (input.is_default && (input.status ?? loc.status) !== "active")
          throw AppException.validation([
            {
              path: "is_default",
              message: "Only an active location can be the main one.",
              code: "archived",
            },
          ]);
        if (input.is_default && !loc.is_default) {
          await tx.inventoryLocation.updateMany({
            where: { store_id: actor.store_id, is_default: true },
            data: { is_default: false },
          });
        }
        const { is_default, ...rest } = input;
        await tx.inventoryLocation.update({
          where: { id },
          data: {
            ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
            ...(is_default && { is_default: true }),
          },
        });
        // Online orders need somewhere to take stock from.
        if (input.fulfills_online_orders === false || archiving) {
          const online = await tx.inventoryLocation.count({
            where: { store_id: actor.store_id, status: "active", fulfills_online_orders: true },
          });
          if (!online)
            throw AppException.validation([
              {
                path: archiving ? "status" : "fulfills_online_orders",
                message: "At least one active location has to fulfil online orders.",
                code: "last_online",
              },
            ]);
        }
        await this.audit.recordIn(tx, {
          action: "location.updated",
          resource_type: "location",
          resource_id: id,
          store_id: actor.store_id,
          actor_user_id: actor.user_id,
          metadata: { changed: Object.keys(input) },
          request_id: actor.request_id,
        });
      });
      return this.one(actor.store_id, id);
    } catch (err) {
      if (isNameViolation(err)) throw nameTaken();
      throw err;
    }
  }

  private async one(storeId: string, id: string): Promise<LocationView> {
    const loc = (await this.list(storeId)).find((l) => l.id === id);
    if (!loc) throw AppException.notFound("Location");
    return loc;
  }
}
