"use client";

import { cloneElement, useState, type ReactElement } from "react";
import { PERMISSIONS, type StoreAppDetail } from "@cartforge/types";
import type { WishlistSettings } from "@cartforge/validation";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, useToast } from "@cartforge/ui";
import { Toggle } from "@/components/toggle";
import { useAppAction } from "@/lib/apps";
import { useSession } from "@/lib/session";
import { useUnsavedChangesGuard } from "@/lib/use-unsaved-guard";
import { useRefreshWishlist } from "@/lib/wishlist";

const KEYS = [
  "card_heart",
  "card_corner",
  "product_heart",
  "header_heart",
  "icon",
  "guests",
  "share",
  "show_count",
  "one_tap_notify",
  "notify_consent",
  "notify_add_to_wishlist",
  "price_drop_percent",
  "low_stock_at",
  "reminder_days",
] as const satisfies readonly (keyof WishlistSettings)[];
type Editable = Pick<WishlistSettings, (typeof KEYS)[number]>;
const pick = (s: WishlistSettings): Editable =>
  Object.fromEntries(KEYS.map((k) => [k, s[k]])) as Editable;
const clamp = (v: string, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(Number(v)) || min));

/** Apps → Wishlist → Settings: how the heart, the list and Notify me work on the store. */
export function WishlistSettingsForm({ app }: { app: StoreAppDetail }) {
  const { can } = useSession();
  const canEdit = can(PERMISSIONS.APPS_MANAGE);
  const current = app.settings as WishlistSettings;
  const initial = pick(current);
  const [draft, setDraft] = useState(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  useUnsavedChangesGuard(dirty);
  const action = useAppAction();
  const refresh = useRefreshWishlist();
  const toast = useToast();
  const set = <K extends keyof Editable>(k: K, v: Editable[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const save = () =>
    action.mutate(
      {
        kind: "settings",
        key: "wishlist",
        body: {
          ...draft,
          // Saving the look ticks its Getting started step.
          setup_done: [...new Set([...current.setup_done, "look"])],
        },
      },
      {
        onSuccess: () => {
          refresh();
          toast.success("Settings saved");
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div>
        <h2 className="text-lg font-semibold text-fg">Settings</h2>
        <p className="text-sm text-fg-muted">How the wishlist looks and works on your store.</p>
      </div>
      <fieldset disabled={!canEdit} className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader
              title="Heart"
              description="It takes your theme's colours, so it always matches your store."
            />
            <CardBody className="flex flex-col gap-4 pt-0">
              <Toggle
                label="On product cards"
                description="A heart on every product card, in a corner of the photo."
                checked={draft.card_heart}
                onChange={(v) => set("card_heart", v)}
              />
              {draft.card_heart && (
                <F label="Corner" hint="Where the heart sits on the card photo.">
                  <Select
                    value={draft.card_corner}
                    onChange={(e) => set("card_corner", e.target.value as Editable["card_corner"])}
                    className="w-full sm:w-56"
                  >
                    <option value="top_right">Top right</option>
                    <option value="top_left">Top left</option>
                    <option value="bottom_right">Bottom right</option>
                    <option value="bottom_left">Bottom left</option>
                  </Select>
                </F>
              )}
              <Toggle
                label="On the product page"
                description="Beside the product's name."
                checked={draft.product_heart}
                onChange={(v) => set("product_heart", v)}
              />
              <Toggle
                label="In the header"
                description="A heart with the number of saved items. Opens the wishlist page."
                checked={draft.header_heart}
                onChange={(v) => set("header_heart", v)}
              />
              <F label="Icon">
                <Select
                  value={draft.icon}
                  onChange={(e) => set("icon", e.target.value as Editable["icon"])}
                  className="w-full sm:w-56"
                >
                  <option value="heart">Heart</option>
                  <option value="bookmark">Bookmark</option>
                  <option value="star">Star</option>
                </Select>
              </F>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Wishlist" />
            <CardBody className="flex flex-col gap-4 pt-0">
              <Toggle
                label="Guests can save"
                description="Kept in their browser, and added to their account when they sign in."
                checked={draft.guests}
                onChange={(v) => set("guests", v)}
              />
              <Toggle
                label="Share link"
                description="A read-only link to the list. It never shows the shopper's name or email."
                checked={draft.share}
                onChange={(v) => set("share", v)}
              />
              <Toggle
                label="Show how many people saved it"
                description="Shows a number only, never who."
                checked={draft.show_count}
                onChange={(v) => set("show_count", v)}
              />
            </CardBody>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Notify me" />
            <CardBody className="flex flex-col gap-4 pt-0">
              <Toggle
                label="Signed-in shoppers tap once"
                description="Their account email is used, with no form."
                checked={draft.one_tap_notify}
                onChange={(v) => set("one_tap_notify", v)}
              />
              <Toggle
                label="Ask guests for consent to marketing"
                description="Adds your store's consent line under the email field. Back-in-stock emails are sent either way."
                checked={draft.notify_consent}
                onChange={(v) => set("notify_consent", v)}
              />
              <Toggle
                label="Also add to wishlist"
                description="A box in the Notify me sheet, ticked by default."
                checked={draft.notify_add_to_wishlist}
                onChange={(v) => set("notify_add_to_wishlist", v)}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Email rules"
              description="Each shopper gets at most one email a day from this app."
            />
            <CardBody className="flex flex-col gap-4 pt-0">
              <F
                label="Price drop of at least (%)"
                hint="Compared with the price when the item was saved."
              >
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={draft.price_drop_percent}
                  onChange={(e) => set("price_drop_percent", clamp(e.target.value, 1, 90))}
                  className="w-28"
                />
              </F>
              <F label="Low stock at" hint="Items left, for the low-stock email.">
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={draft.low_stock_at}
                  onChange={(e) => set("low_stock_at", clamp(e.target.value, 1, 50))}
                  className="w-28"
                />
              </F>
              <F label="Reminder after (days)" hint="Days after saving, if not bought.">
                <Input
                  type="number"
                  min={1}
                  max={60}
                  value={draft.reminder_days}
                  onChange={(e) => set("reminder_days", clamp(e.target.value, 1, 60))}
                  className="w-28"
                />
              </F>
            </CardBody>
          </Card>
        </div>
      </fieldset>
      {canEdit && (
        <div className="flex gap-3">
          <Button type="submit" disabled={!dirty || action.isPending}>
            {action.isPending ? "Saving…" : "Save"}
          </Button>
          {dirty && (
            <Button type="button" variant="ghost" onClick={() => setDraft(initial)}>
              Discard
            </Button>
          )}
        </div>
      )}
    </form>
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
