"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { HEX_COLOR, colorSwatch } from "@cartforge/types";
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

/**
 * A colour for an option value, like Shopify's colour entries: a name and a swatch picked
 * from the palette, with the colour picker or as a hex code.
 */
export function ColorDialog({
  open,
  initial,
  editing,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: { name: string; hex?: string | null };
  /** Changing an existing value's colour (the name is kept) rather than adding one. */
  editing?: boolean;
  onClose: () => void;
  onSave: (color: { name: string; hex: string }) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? `Color for ${initial.name}` : "Add color"}
      description="Shoppers see this color as the swatch for the value."
    >
      {/* Mounted per opening (the dialog's content mounts only while open), so it starts fresh. */}
      <ColorForm initial={initial} editing={editing} onClose={onClose} onSave={onSave} />
    </Dialog>
  );
}

function ColorForm({
  initial,
  editing,
  onClose,
  onSave,
}: {
  initial: { name: string; hex?: string | null };
  editing?: boolean;
  onClose: () => void;
  onSave: (color: { name: string; hex: string }) => void;
}) {
  const start = initial.hex ?? colorSwatch(initial.name);
  const [name, setName] = useState(initial.name);
  const [hex, setHex] = useState(start && HEX_COLOR.test(start) ? start : "");
  const [tried, setTried] = useState(false);
  const typed = hex.startsWith("#") ? hex : `#${hex}`;
  const valid = HEX_COLOR.test(typed);
  const nameError = !name.trim() ? "Give the color a name" : undefined;
  const hexError = !valid ? "Pick a color, or type one like #16807a" : undefined;

  const save = () => {
    setTried(true);
    if (nameError || hexError) return;
    onSave({ name: name.trim(), hex: typed.toLowerCase() });
  };

  return (
    <div
      className="flex flex-col gap-4"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          save();
        }
      }}
    >
      {!editing && (
        <div className="flex flex-col gap-1">
          <label htmlFor="color-name" className="text-sm">
            Name
          </label>
          <Input
            id="color-name"
            value={name}
            maxLength={80}
            autoFocus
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

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save}>{editing ? "Save color" : "Add color"}</Button>
      </div>
    </div>
  );
}
