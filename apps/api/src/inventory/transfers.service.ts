import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, storeScoped } from "@cartforge/database";
import {
  CATALOG_ERROR_CODES,
  type ListResponse,
  type StockTransferSummary,
} from "@cartforge/types";
import type { StockTransferInput, TransferListQuery } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import { InventoryService, type InventoryActor } from "./inventory.service";
import { LocationsService } from "./locations.service";

type Tx = Prisma.TransactionClient;

const transferInclude = {
  from_location: { select: { id: true, name: true } },
  to_location: { select: { id: true, name: true } },
  items: {
    orderBy: { id: "asc" as const },
    include: {
      variant: {
        select: {
          id: true,
          title: true,
          sku: true,
          product: { select: { id: true, title: true } },
        },
      },
    },
  },
} satisfies Prisma.StockTransferInclude;

type TransferRow = Prisma.StockTransferGetPayload<{ include: typeof transferInclude }>;

/**
 * Moving stock between locations (POS-0). A transfer is applied at once: for each item one
 * `transfer_out` movement at the source and one `transfer_in` at the destination, in a
 * single transaction, so stock is never lost or counted twice.
 */
@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly locations: LocationsService,
    private readonly audit: AuditService,
  ) {}

  async create(input: StockTransferInput, actor: InventoryActor): Promise<StockTransferSummary> {
    const id = await this.prisma.$transaction(async (tx) => {
      const from = await this.locations.findActive(tx, actor.store_id, input.from_location_id);
      const to = await this.locations.findActive(tx, actor.store_id, input.to_location_id);

      const variants = await tx.productVariant.findMany({
        where: storeScoped(actor.store_id, {
          id: { in: input.items.map((i) => i.variant_id) },
          deleted_at: null,
          product: { deleted_at: null },
        }),
        select: { id: true, inventory_tracking: true },
      });
      const byId = new Map(variants.map((v) => [v.id, v]));
      const missing = input.items.flatMap((item, i) => {
        const v = byId.get(item.variant_id);
        if (!v)
          return [{ path: `items.${i}.variant_id`, message: "Item not found.", code: "not_found" }];
        if (!v.inventory_tracking)
          return [
            {
              path: `items.${i}.variant_id`,
              message: "Stock isn't tracked for this item.",
              code: "not_tracked",
            },
          ];
        return [];
      });
      if (missing.length) throw AppException.validation(missing);

      // Lock every level involved in one fixed order, so two transfers in opposite
      // directions can't deadlock.
      const keys = input.items
        .flatMap((i) => [
          { variant_id: i.variant_id, location_id: from.id },
          { variant_id: i.variant_id, location_id: to.id },
        ])
        .sort((a, b) =>
          a.variant_id === b.variant_id
            ? a.location_id.localeCompare(b.location_id)
            : a.variant_id.localeCompare(b.variant_id),
        );
      const locked = new Map<string, { on_hand: number; reserved: number }>();
      for (const k of keys) {
        const level = await this.inventory.lockLevel(
          tx,
          actor.store_id,
          k.variant_id,
          k.location_id,
        );
        locked.set(`${k.variant_id}:${k.location_id}`, level);
      }
      const short = input.items.flatMap((item, i) => {
        const level = locked.get(`${item.variant_id}:${from.id}`)!;
        const available = level.on_hand - level.reserved;
        return available >= item.quantity
          ? []
          : [
              {
                path: `items.${i}.quantity`,
                message: `Only ${Math.max(available, 0)} available at ${from.name}.`,
                code: "insufficient_stock",
              },
            ];
      });
      if (short.length) {
        throw new AppException(
          CATALOG_ERROR_CODES.TRANSFER_INSUFFICIENT_STOCK,
          `Not enough stock at ${from.name}.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          short,
        );
      }

      const transfer = await tx.stockTransfer.create({
        data: {
          store_id: actor.store_id,
          number: await this.nextNumber(tx, actor.store_id),
          from_location_id: from.id,
          to_location_id: to.id,
          note: input.note ?? null,
          created_by: actor.user_id,
          items: {
            create: input.items.map((i) => ({
              store_id: actor.store_id,
              variant_id: i.variant_id,
              quantity: i.quantity,
            })),
          },
        },
      });
      const reference = { type: "stock_transfer", id: transfer.id };
      const reason = `Transfer T${transfer.number}: ${from.name} → ${to.name}`;
      for (const item of input.items) {
        for (const [location_id, type, quantity] of [
          [from.id, "transfer_out", -item.quantity],
          [to.id, "transfer_in", item.quantity],
        ] as const) {
          await this.inventory.applyInTx(tx, {
            store_id: actor.store_id,
            variant_id: item.variant_id,
            location_id,
            mode: "delta",
            quantity,
            type,
            reason,
            reference,
            actor_id: actor.user_id,
            request_id: actor.request_id,
          });
        }
      }
      await this.audit.recordIn(tx, {
        action: "stock_transfer.created",
        resource_type: "stock_transfer",
        resource_id: transfer.id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: {
          number: transfer.number,
          from: from.id,
          to: to.id,
          items: input.items.length,
          units: input.items.reduce((n, i) => n + i.quantity, 0),
        },
        request_id: actor.request_id,
      });
      return transfer.id;
    });
    const row = await this.prisma.stockTransfer.findUniqueOrThrow({
      where: { id },
      include: transferInclude,
    });
    return (await this.views([row]))[0]!;
  }

  async list(
    storeId: string,
    q: TransferListQuery,
  ): Promise<Omit<ListResponse<StockTransferSummary>, "request_id">> {
    const where: Prisma.StockTransferWhereInput = storeScoped(
      storeId,
      q.location_id
        ? { OR: [{ from_location_id: q.location_id }, { to_location_id: q.location_id }] }
        : {},
    );
    const [total, rows] = await Promise.all([
      this.prisma.stockTransfer.count({ where }),
      this.prisma.stockTransfer.findMany({
        where,
        include: transferInclude,
        orderBy: [{ created_at: "desc" }, { number: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ]);
    return {
      data: await this.views(rows),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.ceil(total / q.page_size),
      },
    };
  }

  private async nextNumber(tx: Tx, storeId: string): Promise<number> {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO store_sequences (store_id, name, value) VALUES (${storeId}::uuid, 'stock_transfer', 1)
      ON CONFLICT (store_id, name) DO UPDATE SET value = store_sequences.value + 1
      RETURNING value`;
    return rows[0]!.value;
  }

  private async views(rows: TransferRow[]): Promise<StockTransferSummary[]> {
    const actorIds = [
      ...new Set(rows.map((r) => r.created_by).filter((x): x is string => Boolean(x))),
    ];
    const users = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true },
        })
      : [];
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => ({
      id: r.id,
      number: `T${r.number}`,
      from_location: r.from_location,
      to_location: r.to_location,
      note: r.note,
      items: r.items.map((i) => ({
        variant_id: i.variant_id,
        product_id: i.variant.product.id,
        product_title: i.variant.product.title,
        variant_title: i.variant.title,
        sku: i.variant.sku,
        quantity: i.quantity,
      })),
      total_units: r.items.reduce((n, i) => n + i.quantity, 0),
      created_by: (r.created_by && byId.get(r.created_by)) || null,
      created_at: r.created_at.toISOString(),
    }));
  }
}
