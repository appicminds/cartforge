import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { POS_DEVICE_HEADER, POS_ERROR_CODES } from "@cartforge/types";
import { sha256 } from "../auth/tokens";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";

/** The paired register a request comes from (set by PosDeviceGuard). */
export interface PosDeviceContext {
  device_id: string;
  store_id: string;
  register_id: string;
  location_id: string;
  /** The admin asked this device to reload everything (POS-3). */
  refresh_requested: boolean;
}

/** Registers report their health on every request (POS-3). */
export const POS_PENDING_HEADER = "X-Pos-Pending";
export const POS_APP_VERSION_HEADER = "X-Pos-App-Version";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      posDevice?: PosDeviceContext;
    }
  }
}

/** How often "last seen" is written; registers sync every few seconds. */
const SEEN_EVERY_MS = 60_000;

export function deviceUnauthorized() {
  return new AppException(
    POS_ERROR_CODES.DEVICE_UNAUTHORIZED,
    "This register isn't paired any more. Pair it again from the admin.",
    HttpStatus.UNAUTHORIZED,
  );
}

/**
 * Registers sign every request with their device token (docs/POS.md §3), never with a
 * session cookie. The token is refused once the device is revoked, its register is
 * archived, its shop is archived, or the store is suspended.
 */
@Injectable()
export class PosDeviceGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const token = req.get(POS_DEVICE_HEADER);
    if (!token || token.length < 20 || token.length > 200) throw deviceUnauthorized();
    const device = await this.prisma.posDevice.findUnique({
      where: { token_hash: sha256(token) },
      include: { register: { include: { location: { select: { status: true } } } } },
    });
    if (!device || device.revoked_at) throw deviceUnauthorized();
    const store = await this.prisma.store.findUnique({
      where: { id: device.store_id },
      select: { status: true },
    });
    if (
      device.register.status !== "active" ||
      device.register.location.status !== "active" ||
      store?.status !== "active"
    ) {
      throw deviceUnauthorized();
    }
    req.posDevice = {
      device_id: device.id,
      store_id: device.store_id,
      register_id: device.register_id,
      location_id: device.register.location_id,
      refresh_requested: device.refresh_requested_at !== null,
    };
    const pendingRaw = req.get(POS_PENDING_HEADER);
    const pending =
      pendingRaw && /^\d{1,7}$/.test(pendingRaw) ? Number(pendingRaw) : device.pending_events;
    const version = req.get(POS_APP_VERSION_HEADER)?.slice(0, 40) || device.app_version;
    if (
      !device.last_seen_at ||
      Date.now() - device.last_seen_at.getTime() > SEEN_EVERY_MS ||
      pending !== device.pending_events ||
      version !== device.app_version
    ) {
      const now = new Date();
      await this.prisma.posDevice.update({
        where: { id: device.id },
        data: {
          last_seen_at: now,
          app_version: version,
          pending_events: pending,
          ...(pendingRaw !== undefined && { pending_reported_at: now }),
        },
      });
    }
    return true;
  }
}
