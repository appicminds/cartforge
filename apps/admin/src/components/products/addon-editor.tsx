"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Link2, Plus, Tag, Trash2 } from "lucide-react";
import { PERMISSIONS, type AddonGroupView } from "@cartforge/types";
import {
  formatMoney,
  minorToDecimalString,
  parseMoneyToMinor,
  type AddonGroupInput,
} from "@cartforge/validation";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  IconButton,
  Input,
  Select,
  useToast,
} from "@cartforge/ui";
import { TargetPicker, type Scope } from "@/components/discounts/discount-editor";
import { Toggle } from "@/components/toggle";
import { useAddonAction, useProductVariants } from "@/lib/addons";
import { ApiError } from "@/lib/api-client";
import { useProductList } from "@/lib/products";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";

interface DraftOption {
  key: string;
  id?: string;
  label: string;
  description: string;
  tag: string;
  kind: "fixed" | "product";
  price: string;
  product_id: string;
  variant_id: string;
  is_default: boolean;
}

let seq = 0;
const newKey = () => `n${++seq}`;

const blank = (first: boolean): DraftOption => ({
  key: newKey(),
  label: "",
  description: "",
  tag: first ? "Included" : "",
  kind: "fixed",
  price: first ? "0" : "",
  product_id: "",
  variant_id: "",
  is_default: first,
});

/** Picks the product (and variant, for products with variants) an option adds to the cart. */
function LinkedProduct({
  productId,
  variantId,
  onChange,
  error,
  currency,
}: {
  productId: string;
  variantId: string;
  onChange: (productId: string, variantId: string) => void;
  error?: string;
  currency: string;
}) {
  const list = useProductList({ page: 1, page_size: 100, sort: "title", order: "asc" });
  const detail = useProductVariants(productId);
  const variants = productId && detail.data?.id === productId ? detail.data.variants : [];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Product" required error={error}>
        {({ id, invalid }) => (
          <Select
            id={id}
            invalid={invalid}
            value={productId}
            onChange={(e) => onChange(e.target.value, "")}
          >
            <option value="">Choose a product</option>
            {(list.data?.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {variants.length > 1 ? (
        <Field label="Variant" required>
          {({ id }) => (
            <Select id={id} value={variantId} onChange={(e) => onChange(productId, e.target.value)}>
              <option value="">Choose a variant</option>
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.title}
                  {v.price_minor !== null ? ` · ${formatMoney(v.price_minor, currency)}` : ""}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ) : (
        <VariantAutoPick
          variants={variants}
          variantId={variantId}
          onPick={(v) => onChange(productId, v)}
          currency={currency}
        />
      )}
    </div>
  );
}

/** Simple products have one variant: pick it without asking. */
function VariantAutoPick({
  variants,
  variantId,
  onPick,
  currency,
}: {
  variants: { id: string; price_minor: number | null }[];
  variantId: string;
  onPick: (id: string) => void;
  currency: string;
}) {
  const only = variants[0];
  useEffect(() => {
    if (only && variantId !== only.id) onPick(only.id);
  }, [only, variantId, onPick]);
  return only ? (
    <p className="self-end pb-2 text-sm text-fg-muted">
      Its price: {only.price_minor === null ? "not set" : formatMoney(only.price_minor, currency)}
    </p>
  ) : null;
}

/**
 * Create or edit an add-on group: a choice on product pages, e.g. Sheila with
 * "Standard (included)" and "Customized (+AED 50)", or a real product added alongside.
 */
export function AddonEditor({ group }: { group: AddonGroupView | null }) {
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.PRODUCTS_WRITE);
  const store = useStoreSettings();
  const currency = store.data?.currency ?? "PKR";
  const action = useAddonAction();
  const g = group;

  const [name, setName] = useState(g?.name ?? "");
  const [heading, setHeading] = useState(g?.heading ?? "");
  const [style, setStyle] = useState<"cards" | "list">(g?.style ?? "cards");
  const [scope, setScope] = useState<Scope>(g?.applies_to ?? "all");
  const [products, setProducts] = useState<string[]>(g?.product_ids ?? []);
  const [collections, setCollections] = useState<string[]>(g?.collection_ids ?? []);
  const [active, setActive] = useState(g?.active ?? true);
  const [options, setOptions] = useState<DraftOption[]>(
    g
      ? g.options.map((o) => ({
          key: newKey(),
          id: o.id,
          label: o.label,
          description: o.description,
          tag: o.tag,
          kind: o.kind,
          price: o.price_minor === null ? "" : minorToDecimalString(o.price_minor, currency),
          product_id: o.linked?.product_id ?? "",
          variant_id: o.linked_variant_id ?? "",
          is_default: o.is_default,
        }))
      : [blank(true), blank(false)],
  );
  const [removing, setRemoving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const patch = (key: string, p: Partial<DraftOption>) =>
    setOptions((list) => list.map((o) => (o.key === key ? { ...o, ...p } : o)));
  const move = (i: number, by: number) =>
    setOptions((list) => {
      const next = [...list];
      const [o] = next.splice(i, 1);
      next.splice(i + by, 0, o!);
      return next;
    });

  // ── Request and local checks ──
  const local: Record<string, string> = {};
  if (!name.trim()) local.name = "Enter a name";
  const body: AddonGroupInput = {
    name: name.trim(),
    heading: heading.trim(),
    style,
    applies_to: scope,
    collection_ids: scope === "collections" ? collections : [],
    product_ids: scope === "products" ? products : (g?.product_ids ?? []),
    excluded_product_ids: g?.excluded_product_ids ?? [],
    active,
    options: options.map((o, i) => {
      let price: number | null = null;
      if (o.price.trim()) {
        const m = parseMoneyToMinor(o.price, currency);
        if (m === null || Number.isNaN(m)) local[`options.${i}.price_minor`] = "Enter an amount";
        else price = m;
      } else if (o.kind === "fixed")
        local[`options.${i}.price_minor`] = "Enter a price (0 = included)";
      if (!o.label.trim()) local[`options.${i}.label`] = "Enter a name";
      if (o.kind === "product" && !o.variant_id)
        local[`options.${i}.linked_variant_id`] = "Choose a product";
      return {
        ...(o.id ? { id: o.id } : {}),
        label: o.label.trim(),
        description: o.description.trim(),
        tag: o.tag.trim(),
        kind: o.kind,
        price_minor: price,
        linked_variant_id: o.kind === "product" ? o.variant_id || null : null,
        is_default: o.is_default,
      };
    }),
  };
  if (scope === "collections" && !collections.length)
    local.collection_ids = "Choose at least one collection";
  if (scope === "products" && !products.length) local.product_ids = "Choose at least one product";
  const server: Record<string, string> = {};
  if (action.error instanceof ApiError)
    for (const f of action.error.fields) server[f.path] ??= f.message;
  const e = { ...server, ...(submitted ? local : {}) };

  const save = () => {
    setSubmitted(true);
    if (Object.keys(local).length) {
      toast.error("Check the highlighted fields.");
      return;
    }
    action.mutate(
      { kind: "save", id: g?.id, body },
      {
        onSuccess: (saved) => {
          toast.success(g ? "Add-on saved" : "Add-on created");
          if (!g && saved) router.replace(`/admin/addons/${saved.id}`);
        },
        onError: (err) =>
          toast.error(
            err instanceof ApiError && err.fields.length
              ? "Check the highlighted fields."
              : err.message,
          ),
      },
    );
  };

  const def = options.find((o) => o.is_default) ?? options[0];
  const priceText = (o: DraftOption) => {
    if (o.kind === "product" && !o.price.trim()) return "its own price";
    const m = parseMoneyToMinor(o.price || "0", currency);
    return !m || Number.isNaN(m) ? "included" : `+${formatMoney(m, currency)}`;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <fieldset disabled={!canEdit || action.isPending} className="flex min-w-0 flex-col gap-6">
        <Card>
          <CardHeader title="Details" />
          <CardBody className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Name"
                required
                error={e.name}
                hint="Shown on the cart and order, e.g. Sheila."
              >
                {({ id, describedBy, invalid }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    invalid={invalid}
                    value={name}
                    placeholder="Sheila"
                    onChange={(ev) => setName(ev.target.value)}
                  />
                )}
              </Field>
              <Field label="Heading" hint="Above the choices on the product page.">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    value={heading}
                    placeholder="Choose your sheila"
                    onChange={(ev) => setHeading(ev.target.value)}
                  />
                )}
              </Field>
            </div>
            <Field label="Look" hint="How the theme shows the choices.">
              {({ id, describedBy }) => (
                <Select
                  id={id}
                  aria-describedby={describedBy}
                  value={style}
                  className="sm:w-60"
                  onChange={(ev) => setStyle(ev.target.value as "cards" | "list")}
                >
                  <option value="cards">Cards</option>
                  <option value="list">List</option>
                </Select>
              )}
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Options"
            description="The shopper picks one. The default is selected when the page opens; give it price 0 to make it included."
          />
          <CardBody className="flex flex-col gap-4">
            {options.map((o, i) => (
              <div key={o.key} className="flex flex-col gap-3 rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="radio"
                      name="addon-default"
                      checked={o.is_default}
                      onChange={() =>
                        setOptions((list) =>
                          list.map((x) => ({ ...x, is_default: x.key === o.key })),
                        )
                      }
                      className="size-4 accent-primary"
                    />
                    Default
                  </label>
                  <div className="flex items-center gap-1">
                    <IconButton
                      label="Move up"
                      icon={<ArrowUp />}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    />
                    <IconButton
                      label="Move down"
                      icon={<ArrowDown />}
                      disabled={i === options.length - 1}
                      onClick={() => move(i, 1)}
                    />
                    <IconButton
                      label="Remove option"
                      icon={<Trash2 />}
                      disabled={options.length === 1}
                      onClick={() =>
                        setOptions((list) => {
                          const next = list.filter((x) => x.key !== o.key);
                          if (o.is_default && next[0]) next[0] = { ...next[0], is_default: true };
                          return next;
                        })
                      }
                    />
                  </div>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Option type"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {(
                    [
                      ["fixed", <Tag key="t" />, "Extra price", "Added to the item's price"],
                      [
                        "product",
                        <Link2 key="l" />,
                        "A product",
                        "Added to the cart as its own item",
                      ],
                    ] as const
                  ).map(([k, icon, label, hint]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={o.kind === k}
                      onClick={() =>
                        patch(o.key, {
                          kind: k,
                          price: k === "product" && o.kind !== "product" ? "" : o.price,
                        })
                      }
                      className={`flex items-start gap-2 rounded-md border p-2 text-left text-sm ${o.kind === k ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border hover:bg-surface-sunken"}`}
                    >
                      <span className="mt-0.5 text-fg-muted [&>svg]:size-4">{icon}</span>
                      <span>
                        <span className="block font-medium">{label}</span>
                        <span className="block text-xs text-fg-muted">{hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem]">
                  <Field label="Name" required error={e[`options.${i}.label`]}>
                    {({ id, invalid }) => (
                      <Input
                        id={id}
                        invalid={invalid}
                        value={o.label}
                        placeholder={i === 0 ? "Standard sheila" : "Customized sheila"}
                        onChange={(ev) => patch(o.key, { label: ev.target.value })}
                      />
                    )}
                  </Field>
                  <Field
                    label={o.kind === "product" ? "Price (optional)" : "Extra price"}
                    required={o.kind === "fixed"}
                    error={e[`options.${i}.price_minor`]}
                  >
                    {({ id, invalid }) => (
                      <Input
                        id={id}
                        invalid={invalid}
                        inputMode="decimal"
                        value={o.price}
                        placeholder={o.kind === "product" ? "Its own price" : "0"}
                        onChange={(ev) => patch(o.key, { price: ev.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="Tag">
                    {({ id }) => (
                      <Input
                        id={id}
                        value={o.tag}
                        placeholder="Complimentary"
                        onChange={(ev) => patch(o.key, { tag: ev.target.value })}
                      />
                    )}
                  </Field>
                </div>
                <Field label="Description">
                  {({ id }) => (
                    <Input
                      id={id}
                      value={o.description}
                      placeholder={i === 0 ? "2.25 yards, matching fabric" : "Made to your size"}
                      onChange={(ev) => patch(o.key, { description: ev.target.value })}
                    />
                  )}
                </Field>
                {o.kind === "product" && (
                  <LinkedProduct
                    productId={o.product_id}
                    variantId={o.variant_id}
                    currency={currency}
                    error={e[`options.${i}.linked_variant_id`]}
                    onChange={(product_id, variant_id) => patch(o.key, { product_id, variant_id })}
                  />
                )}
              </div>
            ))}
            {options.length < 10 && (
              <Button
                type="button"
                variant="secondary"
                className="self-start"
                onClick={() => setOptions((list) => [...list, blank(false)])}
              >
                <Plus aria-hidden /> Add option
              </Button>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Shown on" />
          <CardBody>
            <TargetPicker
              label="Products"
              scope={scope}
              setScope={setScope}
              products={products}
              setProducts={setProducts}
              collections={collections}
              setCollections={setCollections}
              allowAll
              error={e.collection_ids ?? e.product_ids}
            />
            {(g?.excluded_product_ids.length ?? 0) > 0 && (
              <p className="mt-3 text-xs text-fg-muted">
                Switched off on {g!.excluded_product_ids.length} product
                {g!.excluded_product_ids.length === 1 ? "" : "s"} from their product page.
              </p>
            )}
          </CardBody>
        </Card>
      </fieldset>

      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title="Summary" />
          <CardBody className="flex flex-col gap-3 text-sm">
            <p className="font-medium">{name || "Untitled add-on"}</p>
            <ul className="flex flex-col gap-1 text-fg-muted">
              {options.map((o) => (
                <li key={o.key}>
                  {o.label || "Option"} · {priceText(o)}
                  {o === def ? " · default" : ""}
                </li>
              ))}
            </ul>
            <p className="text-fg-muted">
              {scope === "all"
                ? "On every product"
                : scope === "collections"
                  ? `On ${collections.length} collection${collections.length === 1 ? "" : "s"}`
                  : `On ${products.length} product${products.length === 1 ? "" : "s"}`}
            </p>
            <Toggle
              label="Active"
              description="Off hides it from every product page."
              checked={active}
              onChange={setActive}
              disabled={!canEdit}
            />
          </CardBody>
        </Card>
        {action.error && !(action.error instanceof ApiError && action.error.fields.length) && (
          <Alert tone="danger" title="Couldn't save">
            {action.error.message}
          </Alert>
        )}
        {canEdit && (
          <div className="flex flex-wrap gap-3">
            <Button onClick={save} disabled={action.isPending}>
              {g ? "Save" : "Create add-on"}
            </Button>
            {g && (
              <Button variant="secondary" onClick={() => setRemoving(true)}>
                Delete
              </Button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={removing}
        title="Delete this add-on?"
        description="It disappears from product pages and carts. Past orders keep what was bought."
        confirmLabel="Delete"
        destructive
        pending={action.isPending}
        onClose={() => setRemoving(false)}
        onConfirm={() =>
          g &&
          action.mutate(
            { kind: "remove", id: g.id },
            {
              onSuccess: () => {
                toast.success("Add-on deleted");
                router.replace("/admin/addons");
              },
            },
          )
        }
      />
    </div>
  );
}
