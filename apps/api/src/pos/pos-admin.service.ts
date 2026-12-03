import { randomInt } from "node:crypto";
import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, storeScoped, type PosDevice } from "@cartforge/database";
import {
  PERMISSIONS,
  POS_ERROR_CODES,
  type PosActivity,
  type PosDeviceSummary,
  type PosFlag,
  type PosFlagKind,
  type PosPairingCode,
  type PosRegisterSummary,
  type PosStaffRow,
  type PosTenderKind,
  type PosWalletDetails,
} from "@cartforge/types";
import type { PosStaffSet, RegisterCreate, RegisterUpdate } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { sha256 } from "../auth/tokens";
import { AppException } from "../common/app-exception";
import type { InventoryActor } from "../inventory/inventory.service";
import { LocationsService } from "../inventory/locations.service";
import { PrismaService } from "../prisma/prisma.service";
import { hashPin } from "./pin";

type Tx = Prisma.TransactionClient;

/** Pairing codes: no look-alikes (0/O, 1/I/L), 8 characters, valid for 15 minutes. */
export const PAIRING_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const PAIRING_TTL_MS = 15 * 60_000;

/** Wrong PINs on a register before the staff member is locked (unlocked by a new PIN). */
export const MAX_PIN_ATTEMPTS = 5;

const registerInclude = {
  location: { select: { id: true, name: true } },
  devices: { where: { revoked_at: null }, orderBy: { paired_at: "asc" as const } },
} satisfies Prisma.PosRegisterInclude;

type RegisterRow = Prisma.PosRegisterGetPayload<{ include: typeof registerInclude }>;

const FLAG_MESSAGES: Record<PosFlagKind, string> = {
  negative_stock: "Sold more than the shop had in stock.",
  price_changed: "The register charged a different price from the current one.",
  total_mismatch: "The register's total differs from the server's calculation.",
  unknown_item: "An item on the sale no longer exists.",
  return_over_limit: "A return was larger than what was left to refund on the sale.",
  discount_over_limit:
    "A discount was used more often than its limit while registers were offline.",
  pay_unverified: "A sale was marked paid by phone, but no matching wallet payment was found.",
};

/** Admin side of the Point of Sale (docs/POS.md): registers, devices, staff, sync flags. */
@Injectable()
export class PosAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locations: LocationsService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Registers ─────────────

  async listRegisters(storeId: string, includeArchived: boolean): Promise<PosRegisterSummary[]> {
    const rows = await this.prisma.posRegister.findMany({
      where: storeScoped(storeId, includeArchived ? {} : { status: "active" as const }),
      include: registerInclude,
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });
    return rows.map((r) => this.registerView(r));
  }

  async getRegister(storeId: string, id: string): Promise<PosRegisterSummary> {
    return this.registerView(await this.findRegister(this.prisma, storeId, id));
  }

  async createRegister(input: RegisterCreate, actor: InventoryActor): Promise<PosRegisterSummary> {
    const id = await this.prisma.$transaction(async (tx) => {
      await this.assertLocation(tx, actor.store_id, input.location_id);
      const reg = await this.codeGuard(() =>
        tx.posRegister.create({
          data: {
            store_id: actor.store_id,
            location_id: input.location_id,
            name: input.name,
            code: input.code,
            receipt_header: input.receipt_header ?? null,
            receipt_footer: input.receipt_footer ?? null,
            tenders: input.tenders,
            wallet_details: input.wallet_details,
            default_float_minor: BigInt(input.default_float_minor),
            max_discount_bps: input.max_discount_bps,
            auto_print: input.auto_print,
          },
        }),
      );
      await this.audit.recordIn(tx, {
        action: "pos_register.created",
        resource_type: "pos_register",
        resource_id: reg.id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: reg.name, code: reg.code },
        request_id: actor.request_id,
      });
      return reg.id;
    });
    return this.getRegister(actor.store_id, id);
  }

  async updateRegister(
    id: string,
    input: RegisterUpdate,
    actor: InventoryActor,
  ): Promise<PosRegisterSummary> {
    await this.prisma.$transaction(async (tx) => {
      const reg = await this.findRegister(tx, actor.store_id, id);
      if (reg.status === "archived") throw AppException.conflict("This register is archived.");
      if (input.location_id) await this.assertLocation(tx, actor.store_id, input.location_id);
      const data: Prisma.PosRegisterUncheckedUpdateInput = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.code !== undefined) data.code = input.code;
      if (input.location_id !== undefined) data.location_id = input.location_id;
      if (input.receipt_header !== undefined) data.receipt_header = input.receipt_header ?? null;
      if (input.receipt_footer !== undefined) data.receipt_footer = input.receipt_footer ?? null;
      if (input.tenders !== undefined) data.tenders = input.tenders;
      if (input.wallet_details !== undefined) data.wallet_details = input.wallet_details;
      if (input.default_float_minor !== undefined)
        data.default_float_minor = BigInt(input.default_float_minor);
      if (input.max_discount_bps !== undefined) data.max_discount_bps = input.max_discount_bps;
      if (input.auto_print !== undefined) data.auto_print = input.auto_print;
      await this.codeGuard(() => tx.posRegister.update({ where: { id }, data }));
      await this.audit.recordIn(tx, {
        action: "pos_register.updated",
        resource_type: "pos_register",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { fields: Object.keys(data) },
        request_id: actor.request_id,
      });
    });
    return this.getRegister(actor.store_id, id);
  }

  /**
   * Archiving signs out every device on the register at once, including sales they
   * haven't synced yet (a stolen register must stop at once). The admin warns first.
   */
  async archiveRegister(id: string, actor: InventoryActor): Promise<PosRegisterSummary> {
    await this.prisma.$transaction(async (tx) => {
      const reg = await this.findRegister(tx, actor.store_id, id);
      if (reg.status === "archived") return;
      await tx.posRegister.update({ where: { id }, data: { status: "archived" } });
      await tx.posDevice.updateMany({
        where: { register_id: id, revoked_at: null },
        data: { revoked_at: new Date() },
      });
      await tx.posPairingCode.deleteMany({ where: { register_id: id, used_at: null } });
      await this.audit.recordIn(tx, {
        action: "pos_register.archived",
        resource_type: "pos_register",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: reg.name },
        request_id: actor.request_id,
      });
    });
    return this.getRegister(actor.store_id, id);
  }

  // ───────────── Pairing and devices ─────────────

  /** A one-time code to type on the device; replaces any earlier unused code. */
  async createPairingCode(registerId: string, actor: InventoryActor): Promise<PosPairingCode> {
    const code = Array.from(
      { length: 8 },
      () => PAIRING_ALPHABET[randomInt(PAIRING_ALPHABET.length)],
    ).join("");
    const expires = new Date(Date.now() + PAIRING_TTL_MS);
    await this.prisma.$transaction(async (tx) => {
      const reg = await this.findRegister(tx, actor.store_id, registerId);
      if (reg.status === "archived") throw AppException.conflict("This register is archived.");
      await tx.posPairingCode.deleteMany({ where: { register_id: registerId, used_at: null } });
      await tx.posPairingCode.create({
        data: {
          store_id: actor.store_id,
          register_id: registerId,
          code_hash: sha256(code),
          expires_at: expires,
          created_by: actor.user_id,
        },
      });
      await this.audit.recordIn(tx, {
        action: "pos_register.pairing_code_created",
        resource_type: "pos_register",
        resource_id: registerId,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        request_id: actor.request_id,
      });
    });
    return { code, expires_at: expires.toISOString() };
  }

  async revokeDevice(deviceId: string, actor: InventoryActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const device = await tx.posDevice.findFirst({
        where: storeScoped(actor.store_id, { id: deviceId }),
      });
      if (!device) throw AppException.notFound("Device");
      if (device.revoked_at) return;
      await tx.posDevice.update({ where: { id: deviceId }, data: { revoked_at: new Date() } });
      await this.audit.recordIn(tx, {
        action: "pos_device.revoked",
        resource_type: "pos_device",
        resource_id: deviceId,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { label: device.label, register_id: device.register_id },
        request_id: actor.request_id,
      });
    });
  }

  /**
   * Asks a device to reload its settings, catalog and app at its next contact (POS-3), e.g.
   * after a price change that must show now. Pending sales are sent first.
   */
  async requestRefresh(deviceId: string, actor: InventoryActor): Promise<PosDeviceSummary> {
    const device = await this.prisma.posDevice.findFirst({
      where: storeScoped(actor.store_id, { id: deviceId, revoked_at: null }),
    });
    if (!device) throw AppException.notFound("Device");
    const updated = await this.prisma.posDevice.update({
      where: { id: deviceId },
      data: { refresh_requested_at: new Date() },
    });
    await this.audit.record({
      action: "pos_device.refresh_requested",
      resource_type: "pos_device",
      resource_id: deviceId,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      metadata: { label: device.label, register_id: device.register_id },
      request_id: actor.request_id,
    });
    return deviceView(updated);
  }

  // ───────────── Staff PINs ─────────────

  async listStaff(storeId: string): Promise<PosStaffRow[]> {
    const [members, pins] = await Promise.all([
      this.prisma.storeMembership.findMany({
        where: { store_id: storeId, status: "active" },
        include: { user: { select: { id: true, name: true, email: true } }, role: true },
        orderBy: { created_at: "asc" },
      }),
      this.prisma.posStaff.findMany({ where: { store_id: storeId } }),
    ]);
    const byUser = new Map(pins.map((p) => [p.user_id, p]));
    const now = Date.now();
    return members.map((m) => {
      const pin = byUser.get(m.user_id);
      return {
        user_id: m.user_id,
        name: m.user.name,
        email: m.user.email,
        role_name: m.role.name,
        can_sell: m.role.permissions.includes(PERMISSIONS.POS_SELL),
        has_pin: Boolean(pin && !pin.disabled_at),
        pin_set_at: pin && !pin.disabled_at ? pin.pin_set_at.toISOString() : null,
        register_ids: pin?.register_ids ?? [],
        locked: Boolean(pin?.locked_until && pin.locked_until.getTime() > now),
      };
    });
  }

  async setStaff(input: PosStaffSet, actor: InventoryActor): Promise<PosStaffRow> {
    await this.prisma.$transaction(async (tx) => {
      const member = await tx.storeMembership.findUnique({
        where: { store_id_user_id: { store_id: actor.store_id, user_id: input.user_id } },
      });
      if (!member || member.status !== "active") {
        throw new AppException(
          POS_ERROR_CODES.STAFF_NOT_MEMBER,
          "This person isn't on the store's team.",
          HttpStatus.UNPROCESSABLE_ENTITY,
          [{ path: "user_id", message: "Not on the team.", code: "not_member" }],
        );
      }
      if (input.register_ids.length) {
        const found = await tx.posRegister.count({
          where: storeScoped(actor.store_id, { id: { in: input.register_ids } }),
        });
        if (found !== new Set(input.register_ids).size) throw this.registerNotFound();
      }
      const existing = await tx.posStaff.findUnique({
        where: { store_id_user_id: { store_id: actor.store_id, user_id: input.user_id } },
      });
      if (!input.pin && (!existing || existing.disabled_at)) {
        throw AppException.validation([
          { path: "pin", message: "Choose a PIN for this person.", code: "required" },
        ]);
      }
      const pinData = input.pin
        ? {
            pin_hash: hashPin(input.pin),
            pin_set_at: new Date(),
            failed_attempts: 0,
            locked_until: null,
            disabled_at: null,
          }
        : {};
      await tx.posStaff.upsert({
        where: { store_id_user_id: { store_id: actor.store_id, user_id: input.user_id } },
        create: {
          store_id: actor.store_id,
          user_id: input.user_id,
          register_ids: input.register_ids,
          pin_hash: hashPin(input.pin!),
        },
        update: { register_ids: input.register_ids, ...pinData },
      });
      await this.audit.recordIn(tx, {
        action: input.pin ? "pos_staff.pin_set" : "pos_staff.updated",
        resource_type: "user",
        resource_id: input.user_id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { registers: input.register_ids.length || "all" },
        request_id: actor.request_id,
      });
    });
    return (await this.listStaff(actor.store_id)).find((s) => s.user_id === input.user_id)!;
  }

  /** Takes away someone's POS PIN; registers drop them at their next refresh. */
  async removeStaff(userId: string, actor: InventoryActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.posStaff.updateMany({
        where: { store_id: actor.store_id, user_id: userId, disabled_at: null },
        data: { disabled_at: new Date() },
      });
      if (!updated.count) return;
      await this.audit.recordIn(tx, {
        action: "pos_staff.removed",
        resource_type: "user",
        resource_id: userId,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        request_id: actor.request_id,
      });
    });
  }

  // ───────────── Sync flags ─────────────

  async listFlags(storeId: string, status: "open" | "resolved"): Promise<PosFlag[]> {
    const flags = await this.prisma.posSyncFlag.findMany({
      where: storeScoped(storeId, { resolved_at: status === "open" ? null : { not: null } }),
      orderBy: { created_at: "desc" },
      take: 200,
    });
    const orderIds = [...new Set(flags.map((f) => f.order_id).filter(Boolean))] as string[];
    const orders = orderIds.length
      ? await this.prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: {
            id: true,
            number: true,
            receipt_number: true,
            pos_register: { select: { id: true, name: true } },
          },
        })
      : [];
    const byId = new Map(orders.map((o) => [o.id, o]));
    return flags.map((f) => {
      const order = f.order_id ? byId.get(f.order_id) : undefined;
      const kind = f.kind as PosFlagKind;
      return {
        id: f.id,
        kind,
        message: FLAG_MESSAGES[kind] ?? f.kind,
        details: f.details as Record<string, unknown>,
        order: order
          ? { id: order.id, number: order.number, receipt_number: order.receipt_number }
          : null,
        register: order?.pos_register ?? null,
        created_at: f.created_at.toISOString(),
        resolved_at: f.resolved_at?.toISOString() ?? null,
      };
    });
  }

  async resolveFlag(id: string, actor: InventoryActor): Promise<void> {
    const res = await this.prisma.posSyncFlag.updateMany({
      where: { id, store_id: actor.store_id, resolved_at: null },
      data: { resolved_at: new Date(), resolved_by: actor.user_id },
    });
    if (!res.count) {
      const exists = await this.prisma.posSyncFlag.count({
        where: { id, store_id: actor.store_id },
      });
      if (!exists) {
        throw new AppException(
          POS_ERROR_CODES.FLAG_NOT_FOUND,
          "Flag not found.",
          HttpStatus.NOT_FOUND,
        );
      }
    }
  }

  // ───────────── Voids and approvals (POS-2) ─────────────

  async activity(storeId: string): Promise<PosActivity[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { store_id: storeId, resource_type: "pos_register", action: { startsWith: "pos." } },
      orderBy: { created_at: "desc" },
      take: 200,
    });
    const meta = (r: (typeof rows)[number]) => (r.metadata ?? {}) as Record<string, unknown>;
    const userIds = [
      ...new Set(
        rows
          .flatMap((r) => [r.actor_user_id, meta(r).approved_by as string | null])
          .filter(Boolean),
      ),
    ] as string[];
    const regIds = [...new Set(rows.map((r) => r.resource_id).filter(Boolean))] as string[];
    const [users, regs] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      }),
      this.prisma.posRegister.findMany({
        where: { id: { in: regIds } },
        select: { id: true, name: true },
      }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.name]));
    const reg = new Map(regs.map((r) => [r.id, r]));
    return rows.map((r) => {
      const m = meta(r);
      return {
        id: r.id,
        action: r.action.replace(/^pos\./, "") as PosActivity["action"],
        register: (r.resource_id && reg.get(r.resource_id)) || null,
        staff: (r.actor_user_id && name.get(r.actor_user_id)) || null,
        approved_by: (typeof m.approved_by === "string" && name.get(m.approved_by)) || null,
        reason: (m.reason as string | null) ?? null,
        amount_minor: (m.amount_minor as number | null) ?? null,
        receipt_number: (m.receipt_number as string | null) ?? null,
        items: (m.items as number | null) ?? null,
        occurred_at: r.created_at.toISOString(),
      };
    });
  }

  // ───────────── Helpers ─────────────

  private async findRegister(client: Pick<Tx, "posRegister">, storeId: string, id: string) {
    const reg = await client.posRegister.findFirst({
      where: storeScoped(storeId, { id }),
      include: registerInclude,
    });
    if (!reg) throw this.registerNotFound();
    return reg;
  }

  private async assertLocation(tx: Tx, storeId: string, locationId: string) {
    try {
      await this.locations.findActive(tx, storeId, locationId);
    } catch {
      throw new AppException(
        POS_ERROR_CODES.REGISTER_LOCATION_INVALID,
        "Choose an active location for this register.",
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ path: "location_id", message: "Choose an active location.", code: "invalid" }],
      );
    }
  }

  private async codeGuard<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new AppException(
          POS_ERROR_CODES.REGISTER_CODE_TAKEN,
          "Another register already uses this code.",
          HttpStatus.CONFLICT,
          [{ path: "code", message: "Another register already uses this code.", code: "taken" }],
        );
      }
      throw err;
    }
  }

  private registerNotFound() {
    return new AppException(
      POS_ERROR_CODES.REGISTER_NOT_FOUND,
      "Register not found.",
      HttpStatus.NOT_FOUND,
    );
  }

  private registerView(r: RegisterRow): PosRegisterSummary {
    return {
      id: r.id,
      name: r.name,
      code: r.code,
      location: r.location,
      receipt_header: r.receipt_header,
      receipt_footer: r.receipt_footer,
      tenders: r.tenders as PosTenderKind[],
      wallet_details: r.wallet_details as PosWalletDetails,
      default_float_minor: Number(r.default_float_minor),
      max_discount_bps: r.max_discount_bps,
      auto_print: r.auto_print,
      status: r.status,
      devices: r.devices.map(deviceView),
      created_at: r.created_at.toISOString(),
    };
  }
}

export function deviceView(d: PosDevice): PosDeviceSummary {
  return {
    id: d.id,
    label: d.label,
    receipt_prefix: d.receipt_prefix,
    app_version: d.app_version,
    paired_at: d.paired_at.toISOString(),
    last_seen_at: d.last_seen_at?.toISOString() ?? null,
    revoked_at: d.revoked_at?.toISOString() ?? null,
    pending_events: d.pending_events,
    pending_reported_at: d.pending_reported_at?.toISOString() ?? null,
    refresh_requested_at: d.refresh_requested_at?.toISOString() ?? null,
  };
}
