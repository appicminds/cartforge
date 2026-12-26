"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  cloneElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ImagePlus,
  Monitor,
  Plus,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  PERMISSIONS,
  POPUPS_ERROR_CODES,
  SIGNUP_FORM_TYPES,
  SIGNUP_FORM_TYPE_LABELS,
  SIGNUP_LAYOUTS,
  type SignupElement,
  type SignupElementType,
  type SignupFormView,
  type SignupLayout,
  type StorefrontSignupForm,
} from "@cartforge/types";
import { minorToDecimalString, parseMoneyToMinor } from "@cartforge/validation";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  cn,
  Dialog,
  Field,
  Input,
  Menu,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { ApiError } from "@/lib/api-client";
import { useApp } from "@/lib/apps";
import { useMediaLibrary } from "@/lib/media";
import { storefrontUrl, useEditorPreviewBase, useTheme, useThemes } from "@/lib/online-store";
import { useFormAction, useSignupForm } from "@/lib/popups";
import { useSession } from "@/lib/session";
import { useStoreSettings } from "@/lib/store";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";
import { StatusBadge } from "./forms-list";

const BASE = "/admin/apps/popups/forms";

type Draft = Pick<
  SignupFormView,
  | "name"
  | "type"
  | "design"
  | "elements"
  | "success"
  | "teaser"
  | "offer"
  | "trigger"
  | "target"
  | "wait_days"
>;
const toDraft = (f: SignupFormView): Draft => ({
  name: f.name,
  type: f.type,
  design: f.design,
  elements: f.elements,
  success: f.success,
  teaser: f.teaser,
  offer: f.offer,
  trigger: f.trigger,
  target: f.target,
  wait_days: f.wait_days,
});

const LAYOUT_NAMES: Record<SignupLayout, string> = {
  classic_split: "Classic split (photo left)",
  offset_frame: "Offset frame",
  product_breakout: "Product breakout",
  colour_panel: "Colour panel",
  slide_in_card: "Slide-in card",
  top_bar: "Top bar",
  footer_form: "Footer form",
  exit_countdown: "Exit offer with countdown",
  blank: "Plain card",
};

const ELEMENT_NAMES: Record<SignupElementType, string> = {
  eyebrow: "Small heading",
  heading: "Heading",
  text: "Text",
  image: "Image",
  email: "Email field",
  first_name: "First name field",
  phone: "Phone field",
  birthday: "Birthday field",
  consent: "Consent checkbox",
  button: "Button",
  decline: "“No thanks” link",
  divider: "Divider",
  spacer: "Space",
  countdown: "Countdown",
};
const ADDABLE: SignupElementType[] = [
  "eyebrow",
  "heading",
  "text",
  "image",
  "first_name",
  "phone",
  "birthday",
  "consent",
  "decline",
  "countdown",
  "divider",
  "spacer",
];
const FIELDS = new Set<SignupElementType>(["first_name", "phone", "birthday"]);
const TEXTLESS = new Set<SignupElementType>(["image", "divider", "spacer", "countdown"]);

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Apps → Popups → a form: every setting on the left, the live store preview on the right. */
export function FormDesigner({ id }: { id: string }) {
  const q = useSignupForm(id);
  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't open this form">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-[40rem] w-full" />;
  return <Designer key={q.data.updated_at} form={q.data} />;
}

function Designer({ form }: { form: SignupFormView }) {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.POPUPS_MANAGE);
  const settings = useStoreSettings().data;
  const lang = (settings?.locale ?? "en").split("-")[0]!.toLowerCase();
  const currency = settings?.currency ?? "USD";
  const [draft, setDraft] = useState<Draft>(() => toDraft(form));
  const [images, setImages] = useState(form.images);
  const saved = useMemo(() => JSON.stringify(toDraft(form)), [form]);
  const dirty = JSON.stringify(draft) !== saved;
  useUnsavedChangesGuard(dirty);
  const action = useFormAction();
  const toast = useToast();
  const welcome = useSearchParams().get("new") === "1";
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const save = (then?: () => void) =>
    action.mutate(
      { kind: "update", id: form.id, body: draft },
      {
        onSuccess: () => {
          setError(null);
          toast.success("Form saved");
          then?.();
        },
        onError: (e) => setError(e.message),
      },
    );
  const turn = (status: "on" | "off") => {
    const go = () =>
      action.mutate(
        { kind: "status", id: form.id, status },
        {
          onSuccess: () => toast.success(status === "on" ? "Your form is on" : "Your form is off"),
          onError: (e) =>
            setError(
              e instanceof ApiError && e.code === POPUPS_ERROR_CODES.FORMS_ON_LIMIT
                ? e.message
                : e.message,
            ),
        },
      );
    if (dirty) save(go);
    else go();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={BASE}
          className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
        >
          <ArrowLeft aria-hidden className="size-4" /> Forms
        </Link>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-fg">{draft.name}</h2>
        <StatusBadge status={form.status} />
        {canEdit && (
          <>
            <Button
              variant="secondary"
              disabled={!dirty || action.isPending}
              onClick={() => save()}
            >
              {action.isPending ? "Saving…" : "Save"}
            </Button>
            {form.status === "on" ? (
              <Button variant="secondary" disabled={action.isPending} onClick={() => turn("off")}>
                Turn off
              </Button>
            ) : (
              <Button disabled={action.isPending} onClick={() => turn("on")}>
                {dirty ? "Save and turn on" : "Turn on"}
              </Button>
            )}
          </>
        )}
      </div>
      {welcome && form.status === "draft" && (
        <Alert tone="info" title="Your form is a draft">
          Change the words, the offer and when it shows, then turn it on. Nothing shows on your
          store until you do.
        </Alert>
      )}
      {error && (
        <Alert tone="danger" title="Couldn't save">
          {error}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader title="Form" />
            <CardBody className="flex flex-col gap-4 pt-0">
              <F label="Name" hint="Only you see it.">
                <Input
                  value={draft.name}
                  maxLength={120}
                  onChange={(e) => set("name", e.target.value)}
                />
              </F>
              <F label="How it shows">
                <Select
                  value={draft.type}
                  onChange={(e) => set("type", e.target.value as Draft["type"])}
                >
                  {SIGNUP_FORM_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {SIGNUP_FORM_TYPE_LABELS[t]}
                    </option>
                  ))}
                </Select>
              </F>
              <F label="Layout">
                <Select
                  value={draft.design.layout}
                  onChange={(e) =>
                    set("design", { ...draft.design, layout: e.target.value as SignupLayout })
                  }
                >
                  {SIGNUP_LAYOUTS.map((l) => (
                    <option key={l} value={l}>
                      {LAYOUT_NAMES[l]}
                    </option>
                  ))}
                </Select>
              </F>
            </CardBody>
          </Card>

          <ElementsCard
            title="Signup step"
            description="Top to bottom, as shoppers see it. Text uses your theme's fonts."
            elements={draft.elements}
            lang={lang}
            images={images}
            onImage={(mid, url) => setImages((m) => ({ ...m, [mid]: url }))}
            onChange={(v) => set("elements", v)}
            addable
          />
          <ElementsCard
            title="After signup"
            description="The code shows here by itself when the form gives one."
            elements={draft.success}
            lang={lang}
            images={images}
            onImage={(mid, url) => setImages((m) => ({ ...m, [mid]: url }))}
            onChange={(v) => set("success", v)}
          />

          <OfferCard offer={draft.offer} currency={currency} onChange={(v) => set("offer", v)} />
          <LookCard
            draft={draft}
            images={images}
            onImage={(mid, url) => setImages((m) => ({ ...m, [mid]: url }))}
            lang={lang}
            set={set}
          />
          <WhenCard draft={draft} set={set} />
          <WhoCard target={draft.target} onChange={(v) => set("target", v)} />
        </fieldset>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <Preview draft={draft} images={images} />
        </div>
      </div>
    </div>
  );
}

// ───────────── Elements ─────────────

function textOf(e: SignupElement, lang: string) {
  return e.text?.[lang] ?? Object.values(e.text ?? {})[0] ?? "";
}

function ElementsCard({
  title,
  description,
  elements,
  lang,
  images,
  onImage,
  onChange,
  addable,
}: {
  title: string;
  description: string;
  elements: SignupElement[];
  lang: string;
  images: Record<string, string>;
  onImage: (id: string, url: string) => void;
  onChange: (v: SignupElement[]) => void;
  addable?: boolean;
}) {
  const move = (i: number, by: number) => {
    const next = [...elements];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x!);
    onChange(next);
  };
  const patch = (i: number, p: Partial<SignupElement>) =>
    onChange(elements.map((e, j) => (j === i ? { ...e, ...p } : e)));
  const add = (type: SignupElementType) =>
    onChange([
      ...elements.slice(
        0,
        Math.max(
          0,
          elements.findIndex((e) => e.type === "button"),
        ),
      ),
      {
        id: `${type}-${Math.random().toString(36).slice(2, 8)}`,
        type,
        ...(TEXTLESS.has(type) ? {} : { text: { [lang]: "" } }),
        ...(FIELDS.has(type) ? { required: false } : {}),
        ...(type === "spacer" ? { size: 16 } : {}),
        ...(type === "image" ? { media_id: null } : {}),
      },
      ...elements.slice(
        Math.max(
          0,
          elements.findIndex((e) => e.type === "button"),
        ),
      ),
    ]);
  const locked = (e: SignupElement) => addable && (e.type === "email" || e.type === "button");
  return (
    <Card>
      <CardHeader
        title={title}
        description={description}
        actions={
          addable ? (
            <Menu
              label="Add an element"
              align="end"
              trigger={
                <span className="inline-flex items-center gap-1 text-sm font-medium">
                  <Plus aria-hidden className="size-4" /> Add
                </span>
              }
              items={ADDABLE.map((t) => ({ label: ELEMENT_NAMES[t], onSelect: () => add(t) }))}
            />
          ) : undefined
        }
      />
      <ol className="flex flex-col divide-y divide-border border-t border-border">
        {elements.map((e, i) => (
          <li key={e.id} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm font-medium text-fg">{ELEMENT_NAMES[e.type]}</span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Move ${ELEMENT_NAMES[e.type]} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp aria-hidden />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Move ${ELEMENT_NAMES[e.type]} down`}
                disabled={i === elements.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown aria-hidden />
              </Button>
              {!locked(e) && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${ELEMENT_NAMES[e.type]}`}
                  onClick={() => onChange(elements.filter((_, j) => j !== i))}
                >
                  <Trash2 aria-hidden />
                </Button>
              )}
            </div>
            {!TEXTLESS.has(e.type) &&
              (e.type === "text" || e.type === "consent" ? (
                <Textarea
                  aria-label={`${ELEMENT_NAMES[e.type]} words`}
                  rows={2}
                  maxLength={400}
                  value={textOf(e, lang)}
                  placeholder={e.type === "consent" ? "Your store's consent words" : ""}
                  onChange={(ev) => patch(i, { text: { ...e.text, [lang]: ev.target.value } })}
                />
              ) : (
                <Input
                  aria-label={`${ELEMENT_NAMES[e.type]} words`}
                  maxLength={200}
                  value={textOf(e, lang)}
                  placeholder={
                    e.type === "email" || FIELDS.has(e.type) ? "Placeholder in the field" : ""
                  }
                  onChange={(ev) => patch(i, { text: { ...e.text, [lang]: ev.target.value } })}
                />
              ))}
            {FIELDS.has(e.type) && (
              <Toggle
                label="Required"
                checked={e.required === true}
                onChange={(v) => patch(i, { required: v })}
              />
            )}
            {e.type === "image" && (
              <ImagePicker
                value={e.media_id ?? null}
                url={(e.media_id && images[e.media_id]) || images.default || null}
                onPick={(mid, url) => {
                  onImage(mid, url);
                  patch(i, { media_id: mid });
                }}
                onClear={() => patch(i, { media_id: null })}
              />
            )}
            {e.type === "spacer" && (
              <Input
                type="number"
                aria-label="Space in pixels"
                min={4}
                max={80}
                value={e.size ?? 16}
                onChange={(ev) =>
                  patch(i, { size: Math.max(4, Math.min(80, Number(ev.target.value) || 16)) })
                }
              />
            )}
            {e.type === "countdown" && (
              <p className="text-xs text-fg-muted">
                Counts down to the offer&apos;s end date (Offer below) in days, hours, minutes and
                seconds. Without an end date it doesn&apos;t show.
              </p>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function ImagePicker({
  value,
  url,
  onPick,
  onClear,
}: {
  value: string | null;
  url: string | null;
  onPick: (id: string, url: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const lib = useMediaLibrary({ page: 1, page_size: 48, type: "image" }, open);
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-sunken">
        {url ? (
          <img src={url} alt="" className="size-full object-cover" />
        ) : (
          <ImagePlus aria-hidden className="size-5 text-fg-subtle" />
        )}
      </span>
      <div className="flex flex-col gap-1">
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {value ? "Change" : "Choose image"}
          </Button>
          {value && (
            <Button size="sm" variant="ghost" onClick={onClear}>
              Use product photo
            </Button>
          )}
        </div>
        {!value && <span className="text-xs text-fg-muted">Your first product&apos;s photo</span>}
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Choose an image"
        className="max-w-2xl"
      >
        {lib.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !lib.data?.data.length ? (
          <p className="py-8 text-center text-sm text-fg-muted">
            No images yet. Upload some in Products or Files.
          </p>
        ) : (
          <ul className="grid max-h-[55vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {lib.data.data.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(a.id, a.large_url ?? a.url);
                    setOpen(false);
                  }}
                  className={cn(
                    "block w-full overflow-hidden rounded-md border-2",
                    a.id === value
                      ? "border-primary"
                      : "border-transparent hover:border-border-strong",
                  )}
                >
                  <img
                    src={a.thumb_url ?? a.url}
                    alt={a.alt_text ?? a.original_filename ?? ""}
                    className="aspect-square w-full object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </div>
  );
}

// ───────────── Offer ─────────────

function OfferCard({
  offer,
  currency,
  onChange,
}: {
  offer: Draft["offer"];
  currency: string;
  onChange: (v: Draft["offer"]) => void;
}) {
  const set = (p: Partial<Draft["offer"]>) => onChange({ ...offer, ...p });
  const [fixed, setFixed] = useState(
    offer.type === "fixed" ? minorToDecimalString(offer.value, currency) : "",
  );
  const [min, setMin] = useState(
    offer.min_subtotal_minor === null
      ? ""
      : minorToDecimalString(offer.min_subtotal_minor, currency),
  );
  return (
    <Card>
      <CardHeader title="Offer" description="What subscribers get. Codes are made in Discounts." />
      <CardBody className="flex flex-col gap-4 pt-0">
        <F label="Give">
          <Select
            value={offer.type}
            onChange={(e) => {
              const type = e.target.value as Draft["offer"]["type"];
              set({
                type,
                value: type === "percent" ? offer.value || 10 : type === "fixed" ? 0 : 0,
              });
              if (type === "fixed") setFixed("");
            }}
          >
            <option value="percent">A percentage off</option>
            <option value="fixed">An amount off</option>
            <option value="free_shipping">Free shipping</option>
            <option value="none">Nothing, emails only</option>
          </Select>
        </F>
        {offer.type === "percent" && (
          <F label="Percent off">
            <Input
              type="number"
              min={1}
              max={90}
              value={offer.value}
              onChange={(e) =>
                set({ value: Math.max(1, Math.min(90, Number(e.target.value) || 1)) })
              }
            />
          </F>
        )}
        {offer.type === "fixed" && (
          <F label={`Amount off (${currency})`}>
            <Input
              inputMode="decimal"
              value={fixed}
              onChange={(e) => {
                setFixed(e.target.value);
                const m = parseMoneyToMinor(e.target.value, currency);
                if (m !== null) set({ value: m });
              }}
            />
          </F>
        )}
        {offer.type !== "none" && (
          <>
            <F label="Codes">
              <Select
                value={offer.codes}
                onChange={(e) => set({ codes: e.target.value as "unique" | "shared" })}
              >
                <option value="unique">A one-time code for each subscriber</option>
                <option value="shared">One code everyone shares</option>
              </Select>
            </F>
            {offer.codes === "shared" && (
              <F label="Shared code" hint="Letters, numbers and dashes. Shown only after signup.">
                <Input
                  value={offer.shared_code ?? ""}
                  maxLength={40}
                  onChange={(e) =>
                    set({
                      shared_code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "") || null,
                    })
                  }
                />
              </F>
            )}
            <F label="Code works for (days)" hint="Leave empty for no end.">
              <Input
                type="number"
                min={1}
                max={365}
                value={offer.expires_days ?? ""}
                onChange={(e) =>
                  set({
                    expires_days: e.target.value
                      ? Math.max(1, Math.min(365, Number(e.target.value)))
                      : null,
                  })
                }
              />
            </F>
            <F label={`Minimum order (${currency})`} hint="Leave empty for any order.">
              <Input
                inputMode="decimal"
                value={min}
                onChange={(e) => {
                  setMin(e.target.value);
                  set({
                    min_subtotal_minor: e.target.value
                      ? parseMoneyToMinor(e.target.value, currency)
                      : null,
                  });
                }}
              />
            </F>
          </>
        )}
        <F
          label="Offer ends"
          hint="Optional. The form stops showing then, and a countdown counts to it."
        >
          <Input
            type="datetime-local"
            value={toLocalInput(offer.ends_at)}
            onChange={(e) =>
              set({ ends_at: e.target.value ? new Date(e.target.value).toISOString() : null })
            }
          />
        </F>
      </CardBody>
    </Card>
  );
}

// ───────────── Look ─────────────

function useThemeSchemes(): { id: string; name: string; background: string; accent: string }[] {
  const live = useThemes().data?.find((t) => t.role === "live");
  const detail = useTheme(live?.id).data;
  const data = detail?.data as
    | { color_schemes?: { id: string; name: string; background: string; accent: string }[] }
    | undefined;
  return data?.color_schemes ?? [];
}

function LookCard({
  draft,
  images,
  onImage,
  lang,
  set,
}: {
  draft: Draft;
  images: Record<string, string>;
  onImage: (id: string, url: string) => void;
  lang: string;
  set: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  const schemes = useThemeSchemes();
  const d = draft.design;
  const photo = ["classic_split", "offset_frame", "colour_panel", "product_breakout"].includes(
    d.layout,
  );
  return (
    <Card>
      <CardHeader
        title="Look"
        description="Fonts, buttons and corners come from your theme. Pick its colours and a photo."
      />
      <CardBody className="flex flex-col gap-4 pt-0">
        <F label="Colours" hint="Your theme's colour schemes.">
          <div role="radiogroup" aria-label="Colours" className="flex flex-wrap gap-2">
            {[{ id: "", name: "Theme default", background: "", accent: "" }, ...schemes].map(
              (s) => {
                const on = (d.scheme ?? "") === s.id;
                return (
                  <button
                    key={s.id || "default"}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set("design", { ...d, scheme: s.id || null })}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm",
                      on ? "border-primary ring-1 ring-primary" : "border-border",
                    )}
                  >
                    {s.id ? (
                      <span
                        aria-hidden
                        className="flex overflow-hidden rounded-full border border-border"
                      >
                        <span className="size-4" style={{ background: s.background }} />
                        <span className="size-4" style={{ background: s.accent }} />
                      </span>
                    ) : null}
                    {s.name}
                  </button>
                );
              },
            )}
          </div>
        </F>
        {photo && (
          <F label="Photo">
            <ImagePicker
              value={d.media_id}
              url={(d.media_id && images[d.media_id]) || images.default || null}
              onPick={(mid, url) => {
                onImage(mid, url);
                set("design", { ...d, media_id: mid });
              }}
              onClear={() => set("design", { ...d, media_id: null })}
            />
          </F>
        )}
        {draft.type === "popup" && (
          <F label="On phones">
            <Select
              value={d.mobile}
              onChange={(e) =>
                set("design", { ...d, mobile: e.target.value as "sheet" | "centred" })
              }
            >
              <option value="sheet">Slides up from the bottom</option>
              <option value="centred">A card in the middle</option>
            </Select>
          </F>
        )}
        {(draft.type === "popup" || draft.type === "slide_in") && (
          <>
            <Toggle
              label="Show a small tab after it's closed"
              description="Shoppers can open the form again from it."
              checked={draft.teaser.enabled}
              onChange={(v) => set("teaser", { ...draft.teaser, enabled: v })}
            />
            {draft.teaser.enabled && (
              <F label="Tab words">
                <Input
                  maxLength={40}
                  value={draft.teaser.text[lang] ?? ""}
                  onChange={(e) =>
                    set("teaser", {
                      ...draft.teaser,
                      text: { ...draft.teaser.text, [lang]: e.target.value },
                    })
                  }
                />
              </F>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}

// ───────────── When and who ─────────────

function NumberOrOff({
  label,
  on,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  on: boolean;
  value: number | null;
  min: number;
  max: number;
  unit: string;
  onChange: (v: number | null) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Toggle label={label} checked={on} onChange={(v) => onChange(v ? min : null)} />
      {on && (
        <label className="ml-7 flex items-center gap-2 text-sm text-fg-muted">
          <Input
            type="number"
            min={min}
            max={max}
            value={value ?? min}
            onChange={(e) => onChange(Math.max(min, Math.min(max, Number(e.target.value) || min)))}
            className="w-24"
            aria-label={`${label}: ${unit}`}
          />
          {unit}
        </label>
      )}
    </div>
  );
}

function WhenCard({
  draft,
  set,
}: {
  draft: Draft;
  set: <K extends keyof Draft>(k: K, v: Draft[K]) => void;
}) {
  const t = draft.trigger;
  const tr = (p: Partial<Draft["trigger"]>) => set("trigger", { ...t, ...p });
  if (draft.type === "embedded")
    return (
      <Card>
        <CardHeader
          title="When it shows"
          description="A footer form is always on the page, above your footer."
        />
      </Card>
    );
  const none = t.delay_seconds === null && t.scroll_percent === null && !t.exit_intent;
  return (
    <Card>
      <CardHeader
        title="When it shows"
        description="It shows at the first of these. With none, straight away."
      />
      <CardBody className="flex flex-col gap-4 pt-0">
        <NumberOrOff
          label="After some time on a page"
          on={t.delay_seconds !== null}
          value={t.delay_seconds}
          min={0}
          max={300}
          unit="seconds"
          onChange={(v) => tr({ delay_seconds: v === null ? null : v || 8 })}
        />
        <NumberOrOff
          label="After scrolling down a page"
          on={t.scroll_percent !== null}
          value={t.scroll_percent}
          min={10}
          max={100}
          unit="% of the page"
          onChange={(v) => tr({ scroll_percent: v === null ? null : v === 10 ? 40 : v })}
        />
        <Toggle
          label="When a visitor is about to leave"
          description="On computers when the pointer heads for the tab bar; on phones on a quick scroll back up."
          checked={t.exit_intent}
          onChange={(v) => tr({ exit_intent: v })}
        />
        <NumberOrOff
          label="Only after a few pages"
          on={t.page_views !== null}
          value={t.page_views}
          min={2}
          max={20}
          unit="pages in the visit"
          onChange={(v) => tr({ page_views: v })}
        />
        {none && <p className="text-xs text-fg-muted">Shows as soon as the page opens.</p>}
        <F label="After someone closes it, wait" hint="Days before it shows to them again.">
          <Input
            type="number"
            min={0}
            max={365}
            value={draft.wait_days}
            onChange={(e) =>
              set("wait_days", Math.max(0, Math.min(365, Number(e.target.value) || 0)))
            }
            className="w-24"
          />
        </F>
      </CardBody>
    </Card>
  );
}

function WhoCard({
  target,
  onChange,
}: {
  target: Draft["target"];
  onChange: (v: Draft["target"]) => void;
}) {
  const set = (p: Partial<Draft["target"]>) => onChange({ ...target, ...p });
  const [urls, setUrls] = useState(target.urls.join("\n"));
  const device = (d: "desktop" | "mobile", on: boolean) => {
    const next = on ? [...new Set([...target.devices, d])] : target.devices.filter((x) => x !== d);
    if (next.length) set({ devices: next });
  };
  return (
    <Card>
      <CardHeader title="Who sees it" />
      <CardBody className="flex flex-col gap-4 pt-0">
        <F label="Visitors">
          <Select
            value={target.visitors}
            onChange={(e) => set({ visitors: e.target.value as Draft["target"]["visitors"] })}
          >
            <option value="all">Everyone</option>
            <option value="new">First visit only</option>
            <option value="returning">Returning visitors</option>
            <option value="not_subscribed">Not signed up yet</option>
          </Select>
        </F>
        <F label="Pages">
          <Select
            value={target.pages}
            onChange={(e) => set({ pages: e.target.value as Draft["target"]["pages"] })}
          >
            <option value="all">Every page</option>
            <option value="home">Home page</option>
            <option value="products">Product pages</option>
            <option value="collections">Collection pages</option>
            <option value="urls">Pages I list</option>
          </Select>
        </F>
        {target.pages === "urls" && (
          <F label="Page addresses" hint="One per line, like /pages/about.">
            <Textarea
              rows={3}
              value={urls}
              onChange={(e) => {
                setUrls(e.target.value);
                set({
                  urls: e.target.value
                    .split("\n")
                    .map((u) => u.trim())
                    .filter((u) => u.startsWith("/"))
                    .slice(0, 50),
                });
              }}
            />
          </F>
        )}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-fg">Devices</span>
          <Toggle
            label="Computers"
            checked={target.devices.includes("desktop")}
            onChange={(v) => device("desktop", v)}
          />
          <Toggle
            label="Phones"
            checked={target.devices.includes("mobile")}
            onChange={(v) => device("mobile", v)}
          />
        </div>
        <p className="text-xs text-fg-muted">
          Signed-in customers who already get your emails never see a form (Settings).
        </p>
      </CardBody>
    </Card>
  );
}

// ───────────── Preview ─────────────

function storefrontShape(d: Draft, images: Record<string, string>): StorefrontSignupForm {
  const img = (id: string | null | undefined) => (id && images[id]) || images.default || null;
  const el = (e: SignupElement) => {
    const { media_id, ...rest } = e;
    return e.type === "image" ? { ...rest, image_url: img(media_id) } : rest;
  };
  const { media_id, ...design } = d.design;
  const { market_ids: _m, ...target } = d.target;
  void _m;
  return {
    id: "00000000-0000-0000-0000-000000000000",
    type: d.type,
    design: { ...design, image_url: img(media_id) },
    elements: d.elements.map(el),
    success: d.success.map(el),
    teaser: d.teaser,
    offer: {
      type: d.offer.type,
      value: d.offer.value,
      min_subtotal_minor: d.offer.min_subtotal_minor,
    },
    trigger: d.trigger,
    target,
    wait_days: d.wait_days,
    ends_at: d.offer.ends_at,
  };
}

/**
 * The form on the store itself: the storefront's home page in a frame, with this form
 * drawn by the storefront's own code and the published theme, so it looks exactly as
 * shoppers will see it.
 */
function Preview({ draft, images }: { draft: Draft; images: Record<string, string> }) {
  const base = useEditorPreviewBase();
  const consent =
    (useApp("popups").data?.settings as { consent_text?: string } | null)?.consent_text ?? "";
  const { store } = useSession();
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [step, setStep] = useState<"form" | "done">("form");
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const src = base ? storefrontUrl(base, "/", { popup_preview: "1" }) : null;
  const origin = src ? new URL(src).origin : null;
  const message = useMemo(
    () => ({
      source: "cf-popups-designer",
      form: storefrontShape(draft, images),
      step,
      phone: device === "phone",
      consent_text: consent.replaceAll("{store}", store?.store_name ?? ""),
    }),
    [draft, images, step, device, consent, store?.store_name],
  );

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin === origin && (e.data as { source?: string })?.source === "cf-popups-preview")
        setReady(true);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [origin]);
  useEffect(() => {
    if (ready && origin) frame.current?.contentWindow?.postMessage(message, origin);
  }, [ready, message, origin]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Step" className="flex gap-1">
          <Seg on={step === "form"} onClick={() => setStep("form")}>
            Signup
          </Seg>
          <Seg on={step === "done"} onClick={() => setStep("done")}>
            After signup
          </Seg>
        </div>
        <div role="group" aria-label="Device" className="flex gap-1">
          <Seg on={device === "desktop"} onClick={() => setDevice("desktop")} label="Computer">
            <Monitor aria-hidden className="size-4" />
          </Seg>
          <Seg on={device === "phone"} onClick={() => setDevice("phone")} label="Phone">
            <Smartphone aria-hidden className="size-4" />
          </Seg>
        </div>
      </div>
      <div className="flex justify-center overflow-hidden rounded-xl border border-border bg-surface-sunken p-3">
        {src ? (
          <div
            className={cn(
              "relative overflow-hidden rounded-lg border border-border bg-white shadow-card",
              device === "phone" ? "h-[40rem] w-[375px]" : "aspect-[16/10] w-full",
            )}
          >
            <iframe
              ref={frame}
              key={src}
              src={src}
              title="Preview of the form on your store"
              className={cn(
                "absolute left-0 top-0 origin-top-left border-0",
                device === "phone" ? "h-full w-full" : "h-[166.67%] w-[166.67%] scale-[0.6]",
              )}
            />
            {!ready && <Skeleton className="absolute inset-0" />}
          </div>
        ) : (
          <p className="p-10 text-center text-sm text-fg-muted">
            The preview shows once your store has an address.
          </p>
        )}
      </div>
      <p className="text-xs text-fg-muted">
        Shown on your store with your live theme. Nothing is saved or sent from the preview.
      </p>
    </div>
  );
}

function Seg({
  on,
  onClick,
  label,
  children,
}: {
  on: boolean;
  onClick: () => void;
  label?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-md px-3 text-sm",
        on ? "bg-surface font-medium text-fg shadow-card" : "text-fg-muted hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

/** A labelled field: the label points at the control inside. */
function F({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => cloneElement(children, { id, "aria-describedby": describedBy })}
    </Field>
  );
}
