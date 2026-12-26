import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, type SignupForm } from "@cartforge/database";
import {
  POPUPS_ERROR_CODES,
  signupFormsOnLimit,
  signupTemplate,
  signupTemplates,
  type SignupDesign,
  type SignupElement,
  type SignupFormListItem,
  type SignupFormView,
  type SignupGoal,
  type SignupOffer,
  type SignupSubscriberView,
  type SignupTarget,
  type SignupTeaser,
  type SignupTemplate,
  type SignupTrigger,
} from "@cartforge/types";
import {
  signupDesignSchema,
  signupOfferSchema,
  signupTargetSchema,
  signupTeaserSchema,
  signupTriggerSchema,
  type PopupsSettings,
  type SignupFormCreateInput,
  type SignupFormListQuery,
  type SignupFormUpdateInput,
  type SignupSubscriberListQuery,
} from "@cartforge/validation";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { toCsv } from "@cartforge/server-kit/csv";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { formImages } from "./popups-images";

export interface PopupsActor {
  store_id: string;
  user_id: string | null;
  request_id?: string;
}

const DAY_MS = 86_400_000;

/** The store's default language for a new form's words: "en-US" → "en". */
const langOf = (locale: string | null | undefined) =>
  (locale ?? "en").split("-")[0]!.toLowerCase() || "en";

/** Stored JSON read back through its schema, so old rows pick up new defaults. */
function parsed<T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  v: unknown,
  fallback: T,
): T {
  const r = schema.safeParse(v);
  return r.success ? (r.data as T) : fallback;
}

export function formView(f: SignupForm): Omit<SignupFormView, "images"> {
  const tpl = signupTemplate("classic_split");
  return {
    id: f.id,
    name: f.name,
    type: f.type as SignupFormView["type"],
    status: f.status as SignupFormView["status"],
    design: parsed<SignupDesign>(signupDesignSchema, f.design, {
      layout: "classic_split",
      scheme: null,
      media_id: null,
      mobile: "sheet",
    }),
    elements: Array.isArray(f.elements) ? (f.elements as unknown as SignupElement[]) : [],
    success: Array.isArray(f.success) ? (f.success as unknown as SignupElement[]) : [],
    teaser: parsed<SignupTeaser>(signupTeaserSchema, f.teaser, tpl.teaser),
    offer: parsed<SignupOffer>(signupOfferSchema, f.offer, tpl.offer),
    trigger: parsed<SignupTrigger>(signupTriggerSchema, f.trigger, signupTriggerSchema.parse({})),
    target: parsed<SignupTarget>(signupTargetSchema, f.target, signupTargetSchema.parse({})),
    wait_days: f.wait_days,
    published_at: f.published_at?.toISOString() ?? null,
    created_at: f.created_at.toISOString(),
    updated_at: f.updated_at.toISOString(),
  };
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

/** Apps → Popups (docs/APPS.md §7): signup forms and their subscribers. */
@Injectable()
export class PopupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly extensions: ExtensionsService,
  ) {}

  async templates(storeId: string, goal: SignupGoal = "discount"): Promise<SignupTemplate[]> {
    return signupTemplates(await this.lang(storeId), goal);
  }

  async list(
    storeId: string,
    q: SignupFormListQuery,
  ): Promise<{
    data: SignupFormListItem[];
    meta: { page: number; page_size: number; total: number; total_pages: number };
  }> {
    const where: Prisma.SignupFormWhereInput = { store_id: storeId };
    if (q.status !== "all") where.status = q.status;
    if (q.q) where.name = { contains: q.q, mode: "insensitive" };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.signupForm.count({ where }),
      this.prisma.signupForm.findMany({
        where,
        // Turned-on forms first, then the newest.
        orderBy: [{ status: "desc" }, { created_at: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ]);
    const since = new Date(Date.now() - 30 * DAY_MS);
    const stats = rows.length
      ? await this.prisma.formDailyStat.groupBy({
          by: ["form_id"],
          where: { store_id: storeId, form_id: { in: rows.map((r) => r.id) }, day: { gte: since } },
          _sum: { views: true, signups: true },
        })
      : [];
    const byForm = new Map(stats.map((s) => [s.form_id, s._sum]));
    return {
      data: rows.map((f) => {
        const v = formView(f);
        const views = byForm.get(f.id)?.views ?? 0;
        const signups = byForm.get(f.id)?.signups ?? 0;
        return {
          id: f.id,
          name: f.name,
          type: v.type,
          status: v.status,
          layout: v.design.layout,
          offer: v.offer,
          views,
          signups,
          signup_rate: views > 0 ? signups / views : null,
          updated_at: v.updated_at,
        };
      }),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.max(1, Math.ceil(total / q.page_size)),
      },
    };
  }

  async get(storeId: string, id: string): Promise<SignupFormView> {
    return this.view(await this.find(storeId, id));
  }

  /** The admin view: the form and the addresses of its images. */
  private async view(f: SignupForm): Promise<SignupFormView> {
    const v = formView(f);
    const ids = [v.design.media_id, ...[...v.elements, ...v.success].map((e) => e.media_id)];
    const images = await formImages(
      this.prisma,
      f.store_id,
      ids.filter((x): x is string => Boolean(x)),
    );
    return { ...v, images: Object.fromEntries(images) };
  }

  /** A new draft from a template, or Start from scratch ("blank"). */
  async create(input: SignupFormCreateInput, actor: PopupsActor): Promise<SignupFormView> {
    const storeId = actor.store_id;
    const tpl = signupTemplate(input.layout, await this.lang(storeId), input.goal);
    const settings = (await this.extensions.settingsOf(storeId, "popups")) as PopupsSettings;
    const form = await this.prisma.$transaction(async (tx) => {
      const f = await tx.signupForm.create({
        data: {
          store_id: storeId,
          name: input.name ?? tpl.form_name,
          type: input.type ?? tpl.type,
          design: json(signupDesignSchema.parse({ layout: input.layout })),
          elements: json(tpl.elements),
          success: json(tpl.success),
          teaser: json(tpl.teaser),
          offer: json(tpl.offer),
          trigger: json(signupTriggerSchema.parse(tpl.trigger ?? {})),
          target: json(signupTargetSchema.parse({})),
          wait_days: settings.default_wait_days,
          created_by: actor.user_id,
        },
      });
      await this.record(tx, "popups.form_created", f.id, actor, {
        layout: input.layout,
        goal: input.goal,
      });
      return f;
    });
    return this.view(form);
  }

  async update(
    id: string,
    input: SignupFormUpdateInput,
    actor: PopupsActor,
  ): Promise<SignupFormView> {
    await this.find(actor.store_id, id);
    const data: Prisma.SignupFormUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.type !== undefined) data.type = input.type;
    if (input.wait_days !== undefined) data.wait_days = input.wait_days;
    for (const k of [
      "design",
      "elements",
      "success",
      "teaser",
      "offer",
      "trigger",
      "target",
    ] as const)
      if (input[k] !== undefined) data[k] = json(input[k]);
    const form = await this.prisma.$transaction(async (tx) => {
      const f = await tx.signupForm.update({ where: { id }, data });
      await this.record(tx, "popups.form_updated", id, actor, { fields: Object.keys(input) });
      return f;
    });
    return this.view(form);
  }

  async duplicate(id: string, actor: PopupsActor): Promise<SignupFormView> {
    const src = await this.find(actor.store_id, id);
    const form = await this.prisma.$transaction(async (tx) => {
      const f = await tx.signupForm.create({
        data: {
          store_id: src.store_id,
          name: `${src.name} (copy)`.slice(0, 120),
          type: src.type,
          design: json(src.design),
          elements: json(src.elements),
          success: json(src.success),
          teaser: json(src.teaser),
          offer: json(src.offer),
          trigger: json(src.trigger),
          target: json(src.target),
          wait_days: src.wait_days,
          created_by: actor.user_id,
        },
      });
      await this.record(tx, "popups.form_duplicated", f.id, actor, { from: id });
      return f;
    });
    return this.view(form);
  }

  /**
   * Turn a form on or off. Turning on checks the plan's limit of forms on at once
   * (trial 1, starter 5, growth 10, scale 20), counted inside the transaction.
   */
  async setStatus(id: string, status: "on" | "off", actor: PopupsActor): Promise<SignupFormView> {
    const storeId = actor.store_id;
    const form = await this.prisma.$transaction(
      async (tx) => {
        const f = await tx.signupForm.findFirst({ where: { id, store_id: storeId } });
        if (!f) throw AppException.notFound("Form");
        if (f.status === status) return f;
        if (status === "on") {
          const store = await tx.store.findUnique({
            where: { id: storeId },
            select: { plan: true },
          });
          const limit = signupFormsOnLimit(store?.plan);
          const on = await tx.signupForm.count({ where: { store_id: storeId, status: "on" } });
          if (on >= limit)
            throw new AppException(
              POPUPS_ERROR_CODES.FORMS_ON_LIMIT,
              limit === 1
                ? "Your plan has 1 form on at a time. Turn the other form off, or upgrade your plan to turn on more."
                : `Your plan has up to ${limit} forms on at a time. Turn one off, or upgrade your plan to turn on more.`,
              HttpStatus.CONFLICT,
            );
        }
        const saved = await tx.signupForm.update({
          where: { id },
          data: { status, ...(status === "on" ? { published_at: new Date() } : {}) },
        });
        await this.record(tx, status === "on" ? "popups.form_on" : "popups.form_off", id, actor);
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return this.view(form);
  }

  /** Deletes the form; its signups (consent records) stay, without the form. */
  async remove(id: string, actor: PopupsActor): Promise<void> {
    const f = await this.find(actor.store_id, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.signupForm.delete({ where: { id: f.id } });
      await this.record(tx, "popups.form_deleted", id, actor, { name: f.name });
    });
  }

  async subscribers(
    storeId: string,
    q: SignupSubscriberListQuery,
  ): Promise<{
    data: SignupSubscriberView[];
    meta: { page: number; page_size: number; total: number; total_pages: number };
  }> {
    const where = this.subscriberWhere(storeId, q);
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.formSignup.count({ where }),
      this.prisma.formSignup.findMany({
        where,
        include: SIGNUP_INCLUDE,
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ]);
    return {
      data: rows.map(subscriberView),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.max(1, Math.ceil(total / q.page_size)),
      },
    };
  }

  /** Every subscriber matching the filters, as CSV (staff with customer access only). */
  async subscribersCsv(storeId: string, q: SignupSubscriberListQuery): Promise<string> {
    const where = this.subscriberWhere(storeId, q);
    const rows: unknown[][] = [];
    const PAGE = 1000;
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.formSignup.findMany({
        where,
        include: SIGNUP_INCLUDE,
        orderBy: { id: "asc" },
        take: PAGE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      for (const r of page) {
        const s = subscriberView(r);
        rows.push([
          s.email,
          s.name ?? "",
          s.form_name ?? "",
          s.created_at,
          s.accepts_marketing ? "yes" : "no",
          s.confirmed_at ?? "",
          s.code ?? "",
          s.code_order_id ? "yes" : "no",
        ]);
      }
      if (page.length < PAGE) break;
      cursor = page[page.length - 1]!.id;
    }
    return toCsv(
      ["Email", "Name", "Form", "Signed up", "Email marketing", "Confirmed", "Code", "Code used"],
      rows,
    );
  }

  /** Uninstall + 30 days: the forms and their stats. Signups stay with the customers. */
  async purgeStore(tx: Prisma.TransactionClient, storeId: string): Promise<void> {
    await tx.formDailyStat.deleteMany({ where: { store_id: storeId } });
    await tx.signupForm.deleteMany({ where: { store_id: storeId } });
  }

  private subscriberWhere(
    storeId: string,
    q: SignupSubscriberListQuery,
  ): Prisma.FormSignupWhereInput {
    const where: Prisma.FormSignupWhereInput = { store_id: storeId };
    if (q.form_id) where.form_id = q.form_id;
    if (q.from || q.to)
      where.created_at = {
        ...(q.from ? { gte: new Date(`${q.from}T00:00:00Z`) } : {}),
        ...(q.to ? { lt: new Date(Date.parse(`${q.to}T00:00:00Z`) + DAY_MS) } : {}),
      };
    if (q.q) {
      const contains = { contains: q.q, mode: "insensitive" as const };
      where.OR = [
        { email: contains },
        { customer: { first_name: contains } },
        { customer: { last_name: contains } },
      ];
    }
    return where;
  }

  private async find(storeId: string, id: string): Promise<SignupForm> {
    const f = await this.prisma.signupForm.findFirst({ where: { id, store_id: storeId } });
    if (!f) throw AppException.notFound("Form");
    return f;
  }

  private async lang(storeId: string): Promise<string> {
    const s = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { locale: true },
    });
    return langOf(s?.locale);
  }

  private record(
    tx: Prisma.TransactionClient,
    action: string,
    formId: string,
    actor: PopupsActor,
    metadata: Prisma.InputJsonValue = {},
  ) {
    return this.audit.recordIn(tx, {
      action,
      resource_type: "signup_form",
      resource_id: formId,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      request_id: actor.request_id,
      metadata,
    });
  }
}

const SIGNUP_INCLUDE = {
  form: { select: { name: true } },
  customer: { select: { first_name: true, last_name: true, accepts_marketing: true } },
} as const;

type SignupRow = Prisma.FormSignupGetPayload<{ include: typeof SIGNUP_INCLUDE }>;

function subscriberView(r: SignupRow): SignupSubscriberView {
  const name = [r.customer?.first_name, r.customer?.last_name].filter(Boolean).join(" ");
  return {
    id: r.id,
    customer_id: r.customer_id,
    email: r.email,
    name: name || null,
    form_id: r.form_id,
    form_name: r.form?.name ?? null,
    accepts_marketing: r.customer?.accepts_marketing ?? false,
    confirmed_at: r.confirmed_at?.toISOString() ?? null,
    code: r.code,
    code_order_id: r.code_order_id,
    created_at: r.created_at.toISOString(),
  };
}
