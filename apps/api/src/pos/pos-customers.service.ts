import { Injectable } from "@nestjs/common";
import { Prisma, type Customer } from "@cartforge/database";
import type { PosCustomer } from "@cartforge/types";
import type { PosCustomerInput } from "@cartforge/validation";
import { PrismaService } from "../prisma/prisma.service";

type Client = Pick<Prisma.TransactionClient, "customer" | "$queryRaw">;

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Customers at the till (POS-2): found by phone, email or name, or added with just a phone
 * number. Phone numbers are matched on their digits, so "0300-1234567" finds "03001234567".
 */
@Injectable()
export class PosCustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async search(storeId: string, q: string): Promise<PosCustomer[]> {
    const d = digits(q);
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM customers c
      WHERE c.store_id = ${storeId}::uuid AND (
        ${d.length >= 4 ? Prisma.sql`regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') LIKE ${`%${d}%`}` : Prisma.sql`false`}
        OR c.email ILIKE ${like}
        OR (COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')) ILIKE ${like})
      ORDER BY c.updated_at DESC
      LIMIT 10`;
    return this.views(rows.map((r) => r.id));
  }

  /** The customer with this email or phone, or a new one. */
  async findOrCreate(client: Client, storeId: string, input: PosCustomerInput): Promise<Customer> {
    if (input.email) {
      const byEmail = await client.customer.findUnique({
        where: { store_id_email: { store_id: storeId, email: input.email } },
      });
      if (byEmail) return byEmail;
    }
    if (input.phone) {
      const rows = await client.$queryRaw<{ id: string }[]>`
        SELECT id FROM customers
        WHERE store_id = ${storeId}::uuid
          AND regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') = ${digits(input.phone)}
        ORDER BY created_at LIMIT 1`;
      if (rows[0]) return client.customer.findUniqueOrThrow({ where: { id: rows[0].id } });
    }
    try {
      return await client.customer.create({
        data: {
          store_id: storeId,
          email: input.email ?? null,
          phone: input.phone ?? null,
          first_name: input.first_name ?? null,
          last_name: input.last_name ?? null,
          tags: ["pos"],
        },
      });
    } catch (err) {
      // Two registers added the same email at once: use the one that won.
      if (
        input.email &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      )
        return client.customer.findUniqueOrThrow({
          where: { store_id_email: { store_id: storeId, email: input.email } },
        });
      throw err;
    }
  }

  async views(ids: string[]): Promise<PosCustomer[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.customer.findMany({
      where: { id: { in: ids } },
      include: { _count: { select: { orders: true } } },
    });
    const byId = new Map(rows.map((c) => [c.id, c]));
    return ids.flatMap((id) => {
      const c = byId.get(id);
      if (!c) return [];
      const name = [c.first_name, c.last_name].filter(Boolean).join(" ") || null;
      return [{ id: c.id, name, phone: c.phone, email: c.email, orders_count: c._count.orders }];
    });
  }
}
