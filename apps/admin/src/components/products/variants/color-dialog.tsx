"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import {
  BASE_COLORS,
  HEX_COLOR,
  colorSwatch,
  guessBaseColors,
  type BaseColor,
} from "@cartforge/types";
import { Button, Dialog, Input, cn } from "@cartforge/ui";

/** Quick picks, light to dark per hue (the colours most products come in). */
const PALETTE = [
  "#111111",
  "#4a4a4a",
  "#8a8a8a",
  "#cfcfcf",
  "#ffffff",
  "#f6efdc",
  "#e8d9b5",
  "#c19a6b",
  "#7a4a2a",
  "#6d1a2a",
  "#d62828",
  "#f2735b",
  "#f07a1a",
  "#f5d21f",
  "#9acd32",
  "#3c9a46",
  "#1f5a32",
  "#16807a",
  "#87ceeb",
  "#1f4fd6",
  "#1f2a6b",
  "#b9a6e0",
  "#7b3fb0",
  "#f2a6c0",
  "#d6338f",
];

export interface ColorEntry {
  name: string;
  hex: string;
  base_colors: BaseColor[];
}
type Initial = { name: string; hex?: string | null; base_colors?: BaseColor[] };

/**
 * A colour in the store's library, like Shopify's colour entries: a name, a swatch picked
 * from the palette, with the colour picker or as a hex code, and the standard colours it
 * counts as. `onSave` resolves to an error message when saving failed.
 */
export function ColorDialog({
  open,
  initial,
  editing,
  renaming,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: Initial;
  /** Changing an existing colour rather than adding one. */
  editing?: boolean;
  /** The name can be changed too (Settings → Colors); on a product it stays. */
  renaming?: boolean;
  onClose: () => void;
  onSave: (color: ColorEntry) => Promise<string | void>;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? (renaming ? "Edit color" : `Color for ${initial.name}`) : "Add color"}
      description={
        editing
          ? "Changes reach every product that uses this color."
          : "Shoppers see this color as the swatch. It's added to your store's colors."
      }
    >
      {/* Mounted per opening (the dialog's content mounts only while open), so it starts fresh. */}
      <ColorForm
        initial={initial}
        editing={editing}
        renaming={renaming}
        onClose={onClose}
        onSave={onSave}
      />
    </Dialog>
  );
}

function ColorForm({
  initial,
  editing,
  renaming,
  onClose,
  onSave,
}: {
  initial: Initial;
  editing?: boolean;
  renaming?: boolean;
  onClose: () => void;
  onSave: (color: ColorEntry) => Promise<string | void>;
}) {
  const start = initial.hex ?? colorSwatch(initial.name);
  const [name, setName] = useState(initial.name);
  const [hex, setHex] = useState(start && HEX_COLOR.test(start) ? start : "");
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const typed = hex.startsWith("#") ? hex : `#${hex}`;
  const valid = HEX_COLOR.test(typed);
  /** Picked by hand; until then they follow the name and swatch. */
  const [picked, setPicked] = useState<BaseColor[] | null>(initial.base_colors ?? null);
  const base = picked ?? guessBaseColors(name, valid ? typed : null);
  const nameError = !name.trim() ? "Give the color a name" : undefined;
  const hexError = !valid ? "Pick a color, or type one like #16807a" : undefined;
  const baseError = !base.length ? "Choose at least one base color" : undefined;
  const showName = !editing || renaming;

  const save = async () => {
    setTried(true);
    if (nameError || hexError || baseError || saving) return;
    setSaving(true);
    setFailed(undefined);
    const err = await onSave({ name: name.trim(), hex: typed.toLowerCase(), base_colors: base });
    setSaving(false);
    if (err) setFailed(err);
  };
  const toggleBase = (b: BaseColor) =>
    setPicked(base.includes(b) ? base.filter((x) => x !== b) : [...base, b].slice(-5));

  return (
    <div
      className="flex flex-col gap-4"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          void save();
        }
      }}
    >
      {showName && (
        <div className="flex flex-col gap-1">
          <label htmlFor="color-name" className="text-sm">
            Name
          </label>
          <Input
            id="color-name"
            value={name}
            maxLength={80}
            autoFocus={!editing}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={(tried && !!nameError) || undefined}
          />
          {tried && nameError && <p className="text-xs text-danger">{nameError}</p>}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-sm">Color</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Quick colors">
          {PALETTE.map((c) => {
            const on = valid && typed.toLowerCase() === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={c}
                onClick={() => setHex(c)}
                className={cn(
                  "relative size-7 rounded-full border border-black/15 outline-offset-2",
                  on && "outline-2 outline-primary",
                )}
                style={{ background: c }}
              >
                {on && (
                  <Check
                    aria-hidden
                    className={cn(
                      "absolute inset-0 m-auto size-4",
                      ["#ffffff", "#f6efdc", "#e8d9b5", "#cfcfcf", "#f5d21f", "#87ceeb"].includes(c)
                        ? "text-black"
                        : "text-white",
                    )}
                  />
                )}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <label className="relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border-strong">
            <span className="sr-only">Pick any color</span>
            <span
              aria-hidden
              className="absolute inset-0"
              style={{
                background: valid ? typed : "conic-gradient(#e33, #fc3, #3c6, #39f, #c3c, #e33)",
              }}
            />
            <input
              type="color"
              value={valid ? typed.toLowerCase() : "#000000"}
              onChange={(e) => setHex(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <div className="flex-1">
            <label htmlFor="color-hex" className="sr-only">
              Hex code
            </label>
            <Input
              id="color-hex"
              value={hex}
              placeholder="#16807a"
              maxLength={7}
              autoFocus={editing}
              onChange={(e) => setHex(e.target.value.trim())}
              aria-invalid={(tried && !!hexError) || undefined}
              className="font-mono"
            />
          </div>
        </div>
        {tried && hexError && <p className="text-xs text-danger">{hexError}</p>}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm">Base colors</legend>
        <p className="-mt-1 text-xs text-fg-muted">
          The standard colors this counts as, so shoppers searching for them find it. Choose more
          than one for a mix, like a navy and white stripe.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {BASE_COLORS.map((b) => {
            const on = base.includes(b);
            const sw = colorSwatch(b === "Rose gold" ? "rose" : b);
            return (
              <button
                key={b}
                type="button"
                aria-pressed={on}
                onClick={() => toggleBase(b)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
                  on
                    ? "border-primary bg-primary/10 font-medium text-fg"
                    : "border-border text-fg-muted hover:bg-surface-sunken",
                )}
              >
                {on ? (
                  <Check aria-hidden className="size-3" />
                ) : (
                  <span
                    aria-hidden
                    className="size-3 rounded-full border border-black/15"
                    style={{ background: sw }}
                  />
                )}
                {b}
              </button>
            );
          })}
        </div>
        {tried && baseError && <p className="text-xs text-danger">{baseError}</p>}
      </fieldset>

      {failed && (
        <p role="alert" className="text-sm text-danger">
          {failed}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={saving}>
          {editing ? "Save color" : "Add color"}
        </Button>
      </div>
    </div>
  );
}
