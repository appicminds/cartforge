"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ImageOff, PackageX } from "lucide-react";
import { PERMISSIONS, type ProductDetail, type ProductVariantSummary } from "@cartforge/types";
import {
  WEIGHT_UNITS,
  minorToDecimalString,
  parseMoneyToMinor,
  type VariantUpdate,
  type WeightUnit,
} from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  cn,
  useToast,
} from "@cartforge/ui";
import { CountrySelect, MoneyInput } from "@/components/products/variants/cells";
import { ApiError } from "@/lib/api-client";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";
import { useUpdateVariant } from "@/lib/inventory";
import { useProduct } from "@/lib/products";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";

/** The variant page's fields, as typed. */
interface Fields {
  price: string;
  compare: string;
  cost: string;
  sku: string;
  barcode: string;
  tracking: boolean;
  cont: boolean;
  threshold: string;
  image: string | null;
  /** Available per location id. */
  stock: Record<string, string>;
  weight: string;
  unit: WeightUnit;
  origin: string;
  hs: string;
}

const COUNT = /^\d{1,7}$/;
const WEIGHT = /^\d{1,9}(\.\d{1,3})?$/;
const HS = /^\d{6,13}$/;

function fieldsOf(v: ProductVariantSummary, currency: string): Fields {
  return {
    price: minorToDecimalString(v.price_minor, currency),
    compare: minorToDecimalString(v.compare_at_minor, currency),
    cost: minorToDecimalString(v.cost_minor, currency),
    sku: v.sku ?? "",
    barcode: v.barcode ?? "",
    tracking: v.inventory_tracking,
    cont: v.continue_selling,
    threshold:
      v.inventory.low_stock_threshold === null ? "" : String(v.inventory.low_stock_threshold),
    image: v.media_asset_id,
    stock: Object.fromEntries(v.levels.map((l) => [l.location_id, String(l.available)])),
    weight: v.weight === null ? "" : String(v.weight),
    unit: v.weight_unit,
    origin: v.country_of_origin ?? "",
    hs: v.hs_code ?? "",
  };
}

type Errors = Partial<Record<keyof Fields | `stock.${string}`, string>>;

function validate(f: Fields, currency: string): Errors {
  const e: Errors = {};
  const money = (k: "price" | "compare" | "cost") => {
    if (f[k].trim() && parseMoneyToMinor(f[k], currency) === null)
      e[k] = "Enter an amount like 19.99";
  };
  money("price");
  money("compare");
  money("cost");
  const price = parseMoneyToMinor(f.price, currency);
  const compare = parseMoneyToMinor(f.compare, currency);
  if (!e.compare && compare !== null && price !== null && compare <= price)
    e.compare = "Compare-at price must be higher than the price.";
  if (f.threshold.trim() && !COUNT.test(f.threshold.trim())) e.threshold = "Whole numbers only";
  for (const [id, v] of Object.entries(f.stock))
    if (!COUNT.test(v.trim())) e[`stock.${id}`] = "Whole numbers only";
  if (f.weight.trim() && !WEIGHT.test(f.weight.trim())) e.weight = "Enter a weight like 0.5";
  const hs = f.hs.replace(/[.\s]/g, "");
  if (hs && !HS.test(hs)) e.hs = "HS codes have 6 to 13 digits.";
  return e;
}

/** Only the fields that changed, as the API wants them. */
function diff(
  f: Fields,
  v: ProductVariantSummary,
  currency: string,
  canAdjust: boolean,
): Partial<VariantUpdate> {
  const base = fieldsOf(v, currency);
  const body: Partial<VariantUpdate> = {};
  const money = (s: string) => parseMoneyToMinor(s, currency);
  const text = (s: string) => (s.trim() ? s.trim() : null);
  if (f.price !== base.price) body.price_minor = money(f.price);
  if (f.compare !== base.compare) body.compare_at_minor = money(f.compare);
  // The API checks compare-at against the price, so send the pair together.
  if (body.compare_at_minor !== undefined && body.price_minor === undefined)
    body.price_minor = money(f.price);
  if (f.cost !== base.cost) body.cost_minor = money(f.cost);
  if (f.sku !== base.sku) body.sku = text(f.sku);
  if (f.barcode !== base.barcode) body.barcode = text(f.barcode);
  if (f.tracking !== base.tracking) body.inventory_tracking = f.tracking;
  if (f.cont !== base.cont) body.continue_selling = f.cont;
  if (f.threshold !== base.threshold)
    body.low_stock_threshold = f.threshold.trim() ? Number(f.threshold) : null;
  if (f.image !== base.image) body.media_asset_id = f.image;
  if (f.weight !== base.weight || f.unit !== base.unit) {
    body.weight = f.weight.trim() ? Number(f.weight) : null;
    body.weight_unit = f.unit;
  }
  if (f.origin !== base.origin) body.country_of_origin = f.origin || null;
  if (f.hs !== base.hs) body.hs_code = f.hs.trim() || null;
  if (canAdjust && f.tracking) {
    const levels = v.levels
      .filter((l) => f.stock[l.location_id] !== base.stock[l.location_id])
      .map((l) => ({
        location_id: l.location_id,
        on_hand: Number(f.stock[l.location_id]) + l.reserved,
      }));
    if (levels.length) body.levels = levels;
  }
  return body;
}

const SERVER_FIELD: Record<string, keyof Fields> = {
  price_minor: "price",
  compare_at_minor: "compare",
  cost_minor: "cost",
  sku: "sku",
  barcode: "barcode",
  low_stock_threshold: "threshold",
  weight: "weight",
  weight_unit: "unit",
  country_of_origin: "origin",
  hs_code: "hs",
};

export default function VariantPage() {
  const { productId, variantId } = useParams<{ productId: string; variantId: string }>();
  const product = useProduct(productId);
  const variant = product.data?.variants.find((v) => v.id === variantId);
  useBreadcrumbTitle(product.data && variant ? `${product.data.title} · ${variant.title}` : null);

  if (product.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton className="h-8 w-72" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-64" />
          <Skeleton className="h-96 lg:col-span-2" />
        </div>
      </div>
    );
  }
  if (product.isError || !variant) {
    const missing =
      !product.isError || (product.error instanceof ApiError && product.error.status === 404);
    if (!missing)
      return (
        <Alert
          tone="danger"
          title="Couldn't load this variant"
          action={
            <Button size="sm" variant="secondary" onClick={() => product.refetch()}>
              Retry
            </Button>
          }
        >
          {product.error?.message}
        </Alert>
      );
    return (
      <Card>
        <EmptyState
          icon={<PackageX />}
          title="Variant not found"
          description="It may have been deleted when its product's options changed."
          action={
            <Button asChild variant="secondary">
              <Link href={`/admin/products/${productId}`}>Back to product</Link>
            </Button>
          }
        />
      </Card>
    );
  }
  return <VariantEditor key={variant.id} product={product.data} variant={variant} />;
}

function VariantEditor({
  product,
  variant,
}: {
  product: ProductDetail;
  variant: ProductVariantSummary;
}) {
  const toast = useToast();
  const { can } = useSession();
  const canWrite = can(PERMISSIONS.PRODUCTS_WRITE);
  const canAdjust = can(PERMISSIONS.INVENTORY_ADJUST);
  const currency = product.currency;
  const update = useUpdateVariant();

  const base = useMemo(() => fieldsOf(variant, currency), [variant, currency]);
  const [f, setF] = useState<Fields>(base);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  // A save (or someone else's) brings a new variant: start again from it.
  useEffect(() => {
    setF(base);
    setServerErrors({});
  }, [base]);

  const body = useMemo(
    () => diff(f, variant, currency, canAdjust),
    [f, variant, currency, canAdjust],
  );
  const unsaved = Object.keys(body).length > 0;
  const errors = { ...validate(f, currency), ...serverErrors };
  const shown = showErrors ? errors : serverErrors;
  useUnsavedChangesGuard(unsaved && !update.isPending);

  const set =
    <K extends keyof Fields>(k: K) =>
    (v: Fields[K]) => {
      setF((s) => ({ ...s, [k]: v }));
      setServerErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
    };

  const save = useCallback(async () => {
    setShowErrors(true);
    setFormError(null);
    if (Object.keys(validate(f, currency)).length) return;
    try {
      await update.mutateAsync({ id: variant.id, body });
      toast.success("Variant saved");
      setShowErrors(false);
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setFormError("Something went wrong. Please try again.");
        return;
      }
      const next: Errors = {};
      let unmatched = false;
      for (const fe of error.fields) {
        const lv = /^levels\.(\d+)/.exec(fe.path);
        const key = lv ? body.levels?.[Number(lv[1])]?.location_id : undefined;
        if (key) next[`stock.${key}`] = fe.message;
        else if (SERVER_FIELD[fe.path]) next[SERVER_FIELD[fe.path]!] = fe.message;
        else unmatched = true;
      }
      setServerErrors(next);
      if (unmatched || !error.fields.length) setFormError(error.message);
    }
  }, [f, currency, update, variant.id, body, toast]);

  const showSaveBar = canWrite && unsaved;
  useEffect(() => {
    if (!showSaveBar) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!update.isPending) void save();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showSaveBar, update.isPending, save]);

  const images = product.media.filter((m) => m.media_type === "image");
  const image = images.find((m) => m.media_asset_id === f.image);
  const productHref = `/admin/products/${product.id}`;
  const multi = variant.levels.length > 1;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex flex-col gap-6 pb-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <Button asChild variant="secondary" size="icon" className="mt-0.5 shrink-0">
          <Link href={productHref} aria-label={`Back to ${product.title}`}>
            <ArrowLeft aria-hidden />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight">{variant.title}</h1>
          <p className="mt-1 text-sm text-fg-muted">
            <Link href={productHref} className="hover:underline">
              {product.title}
            </Link>
          </p>
        </div>
      </div>

      {formError && <Alert tone="danger" title={formError} />}
      {!canWrite && (
        <Alert tone="info" title="View only">
          Your role can view this variant but not change it.
        </Alert>
      )}

      <div className="grid min-w-0 gap-6 lg:grid-cols-3">
        <nav aria-label="Variants" className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardBody className="flex items-center gap-3">
              <Thumb url={images[0]?.thumb_url ?? images[0]?.url} alt="" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{product.title}</p>
                <p className="text-xs text-fg-muted">
                  {product.variants.length} variant{product.variants.length === 1 ? "" : "s"}
                </p>
              </div>
            </CardBody>
          </Card>
          <Card className="overflow-hidden">
            <CardHeader title="Variants" />
            <ul className="mt-2 max-h-[32rem] overflow-y-auto border-t border-border">
              {product.variants.map((v) => {
                const media = product.media.find((m) => m.media_asset_id === v.media_asset_id);
                const current = v.id === variant.id;
                return (
                  <li key={v.id} className="border-b border-border last:border-b-0">
                    <Link
                      href={`${productHref}/variants/${v.id}`}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 px-4 py-2 text-sm hover:bg-surface-muted",
                        current && "bg-surface-muted font-medium",
                      )}
                    >
                      <Thumb url={media?.thumb_url ?? media?.url} alt="" small />
                      <span className="min-w-0 flex-1 truncate">{v.title}</span>
                      {v.inventory_tracking && (
                        <span className="text-xs text-fg-muted tabular-nums">
                          {v.inventory.available}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </nav>

        <fieldset
          disabled={!canWrite || update.isPending}
          className="flex min-w-0 flex-col gap-6 lg:col-span-2"
        >
          <legend className="sr-only">Variant details</legend>

          <Card>
            <CardHeader title="Options" />
            <CardBody className="flex flex-wrap gap-2">
              {variant.option_values.length ? (
                variant.option_values.map((o) => (
                  <Badge key={o.option}>
                    {o.option}: {o.value}
                  </Badge>
                ))
              ) : (
                <p className="text-sm text-fg-muted">This product has no options.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Image"
              description={images.length ? undefined : "Add images on the product first."}
            />
            <CardBody className="flex flex-wrap items-center gap-2">
              {images.length > 0 && (
                <div role="radiogroup" aria-label="Variant image" className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={f.image === null}
                    aria-label="No image"
                    onClick={() => set("image")(null)}
                    className={cn(
                      "flex size-16 items-center justify-center rounded-md border border-border text-fg-subtle",
                      f.image === null && "ring-2 ring-primary",
                    )}
                  >
                    <ImageOff aria-hidden className="size-5" />
                  </button>
                  {images.map((m, i) => (
                    <button
                      key={m.media_asset_id}
                      type="button"
                      role="radio"
                      aria-checked={f.image === m.media_asset_id}
                      aria-label={m.alt_text || `Image ${i + 1}`}
                      onClick={() => set("image")(m.media_asset_id)}
                      className={cn(
                        "size-16 overflow-hidden rounded-md border border-border",
                        f.image === m.media_asset_id && "ring-2 ring-primary",
                      )}
                    >
                      <img src={m.thumb_url ?? m.url} alt="" className="size-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {f.image && !image && (
                <p className="text-sm text-fg-muted">
                  The chosen image is no longer on the product.
                </p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Pricing" />
            <CardBody className="grid gap-4 sm:grid-cols-3">
              <Field label="Price" error={shown.price}>
                {({ id, describedBy }) => (
                  <MoneyInput
                    id={id}
                    aria-describedby={describedBy}
                    currency={currency}
                    value={f.price}
                    onValue={set("price")}
                    invalid={Boolean(shown.price)}
                  />
                )}
              </Field>
              <Field label="Compare-at price" error={shown.compare}>
                {({ id, describedBy }) => (
                  <MoneyInput
                    id={id}
                    aria-describedby={describedBy}
                    currency={currency}
                    value={f.compare}
                    onValue={set("compare")}
                    invalid={Boolean(shown.compare)}
                  />
                )}
              </Field>
              <Field label="Cost per item" hint="Customers never see this." error={shown.cost}>
                {({ id, describedBy }) => (
                  <MoneyInput
                    id={id}
                    aria-describedby={describedBy}
                    currency={currency}
                    value={f.cost}
                    onValue={set("cost")}
                    invalid={Boolean(shown.cost)}
                  />
                )}
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Inventory" />
            <CardBody className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="SKU" error={shown.sku}>
                  {({ id, describedBy }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      value={f.sku}
                      maxLength={100}
                      invalid={Boolean(shown.sku)}
                      onChange={(e) => set("sku")(e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Barcode (ISBN, UPC, GTIN…)" error={shown.barcode}>
                  {({ id, describedBy }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      value={f.barcode}
                      maxLength={100}
                      invalid={Boolean(shown.barcode)}
                      onChange={(e) => set("barcode")(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={f.tracking}
                    onChange={(e) => set("tracking")(e.target.checked)}
                  />
                  Track quantity
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={f.cont}
                    onChange={(e) => set("cont")(e.target.checked)}
                  />
                  Continue selling when out of stock
                </label>
              </div>
              {f.tracking && (
                <>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-sm">
                      <caption className="sr-only">Stock by location</caption>
                      <thead className="bg-surface-muted text-left text-xs text-fg-muted">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-medium">
                            Location
                          </th>
                          <th scope="col" className="px-3 py-2 text-right font-medium">
                            Committed
                          </th>
                          <th scope="col" className="w-36 px-3 py-2 font-medium">
                            Available
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {variant.levels.map((l, i) => {
                          const err = shown[`stock.${l.location_id}`];
                          return (
                            <tr key={l.location_id} className="border-t border-border">
                              <th scope="row" className="px-3 py-2 text-left font-normal">
                                {l.location_name}
                                {i === 0 && multi && (
                                  <span className="ml-2 text-xs text-fg-muted">Main</span>
                                )}
                              </th>
                              <td className="px-3 py-2 text-right text-fg-muted tabular-nums">
                                {l.reserved}
                              </td>
                              <td className="px-3 py-2">
                                <Input
                                  aria-label={`Available at ${l.location_name}`}
                                  inputMode="numeric"
                                  disabled={!canAdjust}
                                  invalid={Boolean(err)}
                                  value={f.stock[l.location_id] ?? "0"}
                                  onChange={(e) =>
                                    set("stock")({ ...f.stock, [l.location_id]: e.target.value })
                                  }
                                  className="tabular-nums"
                                />
                                {err && <p className="mt-1 text-xs text-danger">{err}</p>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!canAdjust && (
                    <p className="text-xs text-fg-muted">
                      Someone with inventory access can change stock.
                    </p>
                  )}
                  <div className="sm:max-w-xs">
                    <Field
                      label="Low-stock alert at"
                      hint="Leave blank for no alert. Counts stock at all locations."
                      error={shown.threshold}
                    >
                      {({ id, describedBy }) => (
                        <Input
                          id={id}
                          aria-describedby={describedBy}
                          inputMode="numeric"
                          invalid={Boolean(shown.threshold)}
                          value={f.threshold}
                          onChange={(e) => set("threshold")(e.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                </>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Shipping" description="Used for shipping rates and customs forms." />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label="Weight" error={shown.weight}>
                {({ id, describedBy }) => (
                  <div className="flex gap-2">
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      inputMode="decimal"
                      placeholder="0.0"
                      invalid={Boolean(shown.weight)}
                      value={f.weight}
                      onChange={(e) => set("weight")(e.target.value)}
                    />
                    <Select
                      aria-label="Weight unit"
                      value={f.unit}
                      onChange={(e) => set("unit")(e.target.value as WeightUnit)}
                      className="w-24"
                    >
                      {WEIGHT_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
              </Field>
              <span aria-hidden className="hidden sm:block" />
              <Field label="Country of origin" error={shown.origin}>
                {({ id, describedBy }) => (
                  <CountrySelect
                    id={id}
                    aria-describedby={describedBy}
                    value={f.origin}
                    onValue={set("origin")}
                  />
                )}
              </Field>
              <Field label="HS code" hint="Harmonized System code for customs." error={shown.hs}>
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    inputMode="numeric"
                    maxLength={20}
                    invalid={Boolean(shown.hs)}
                    value={f.hs}
                    onChange={(e) => set("hs")(e.target.value)}
                  />
                )}
              </Field>
            </CardBody>
          </Card>
        </fieldset>
      </div>

      {showSaveBar && (
        <div
          role="region"
          aria-label="Save changes"
          className="fixed inset-x-0 top-0 z-(--cf-z-savebar) flex h-(--cf-topbar-height) items-center gap-3 bg-savebar-bg px-4 text-savebar-fg shadow-lg sm:px-6"
        >
          <p className="mr-auto flex items-center gap-2 text-sm font-medium">
            <span aria-hidden className="size-2 rounded-full bg-primary" />
            Unsaved changes
          </p>
          <Button
            variant="ghost"
            onClick={() => {
              setF(base);
              setServerErrors({});
              setShowErrors(false);
              setFormError(null);
            }}
            disabled={update.isPending}
            className="text-savebar-fg hover:bg-white/10 hover:text-white"
          >
            Discard
          </Button>
          <Button type="submit" loading={update.isPending} aria-keyshortcuts="Control+S Meta+S">
            Save
          </Button>
        </div>
      )}
    </form>
  );
}

function Thumb({ url, alt, small }: { url?: string | null; alt: string; small?: boolean }) {
  const size = small ? "size-8" : "size-12";
  if (!url)
    return (
      <span
        aria-hidden
        className={cn(
          size,
          "flex shrink-0 items-center justify-center rounded-md bg-surface-muted",
        )}
      >
        <ImageOff className="size-4 text-fg-subtle" />
      </span>
    );
  return <img src={url} alt={alt} className={cn(size, "shrink-0 rounded-md object-cover")} />;
}
