"use client";

import { useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { GripVertical, Link2, Plus, Trash2, Unlink } from "lucide-react";
import { MAX_OPTIONS } from "@cartforge/validation";
import { Button, cn } from "@cartforge/ui";
import { EmptySwatch, Swatch } from "@/components/tag-input";
import { ApiError } from "@/lib/api-client";
import { useSaveStoreColor, useStoreColors } from "@/lib/colors";
import type { TaxonomyAttribute } from "@/lib/taxonomy";
import type { DraftOption, DraftValue, VariantDraftState } from "./draft";
import { ColorDialog } from "./color-dialog";
import {
  SuggestInput,
  isColorOption,
  swatchFor,
  useOptionSuggestions,
  type SuggestionGroup,
} from "./option-suggestions";

const move = <T,>(list: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/** Keeps one empty "Add another value" row at the end of an open option. */
const withTrailing = (o: DraftOption, blank: () => DraftValue): DraftOption =>
  o.values.length && !o.values[o.values.length - 1]!.value.trim()
    ? o
    : { ...o, values: [...o.values, blank()] };

/** Drag to reorder (mouse); Alt+↑/↓ on the handle does the same from the keyboard. */
function useReorder(onMove: (from: number, to: number) => void) {
  const from = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return {
    over,
    handle: (i: number, label: string) => ({
      draggable: true,
      "aria-label": `Reorder ${label}`,
      title: "Drag to reorder (or Alt+↑/↓)",
      onDragStart: (e: DragEvent) => {
        from.current = i;
        e.dataTransfer.effectAllowed = "move";
      },
      onDragEnd: () => {
        from.current = null;
        setOver(null);
      },
      onKeyDown: (e: KeyboardEvent) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        onMove(i, e.key === "ArrowUp" ? i - 1 : i + 1);
      },
    }),
    target: (i: number) => ({
      onDragOver: (e: DragEvent) => {
        if (from.current === null) return;
        e.preventDefault();
        setOver(i);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (from.current !== null) onMove(from.current, i);
        from.current = null;
        setOver(null);
      },
    }),
  };
}

/**
 * Options like Shopify's: one option open at a time with its name and a list of values
 * (a new empty row appears as you type), "Done" folds it into a line of chips, a click on
 * the line opens it again. Nothing is saved until the product's Save.
 */
export function OptionsEditor({
  draft,
  attributes,
  readOnly,
  categoryChosen,
}: {
  draft: VariantDraftState;
  attributes: TaxonomyAttribute[];
  readOnly: boolean;
  categoryChosen: boolean;
}) {
  const { options, setOptions } = draft;
  const [open, setOpen] = useState<string | null>(null);
  const reorder = useReorder((from, to) => setOptions((o) => move(o, from, to)));

  const update = (key: string, fn: (o: DraftOption) => DraftOption) =>
    setOptions((list) => list.map((o) => (o.key === key ? fn(o) : o)));

  const openOption = (key: string) => {
    // Close the one being edited only if it is complete (like Done).
    if (open && draft.problems[open]) return;
    update(key, (o) => withTrailing(o, draft.newValue));
    setOpen(key);
  };
  const addOption = () => {
    if (open && draft.problems[open]) return;
    const o = draft.newOption();
    setOptions((list) => [...list, o]);
    setOpen(o.key);
  };

  if (!options.length) {
    return readOnly ? (
      <p className="text-sm text-fg-muted">This product has no options.</p>
    ) : (
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={addOption}
          className="flex w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <Plus aria-hidden className="size-4" /> Add options like size or color
        </button>
        {!categoryChosen && (
          <p className="text-xs text-fg-subtle">
            Tip: choose a product category to get option and value suggestions that fit it.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <ul aria-label="Options">
        {options.map((o, i) => (
          <li
            key={o.key}
            {...reorder.target(i)}
            className={cn(
              "border-b border-border last:border-b-0",
              reorder.over === i && "bg-primary/5",
            )}
          >
            {open === o.key && !readOnly ? (
              <OpenOption
                option={o}
                index={i}
                draft={draft}
                attributes={attributes}
                takenNames={options.filter((x) => x.key !== o.key).map((x) => x.name)}
                grip={reorder.handle(i, o.name || `option ${i + 1}`)}
                onChange={(fn) => update(o.key, fn)}
                onDone={() => {
                  if (draft.problems[o.key]) return false;
                  update(o.key, (x) => ({ ...x, values: x.values.filter((v) => v.value.trim()) }));
                  setOpen(null);
                  return true;
                }}
                onDelete={() => {
                  setOptions((list) => list.filter((x) => x.key !== o.key));
                  setOpen(null);
                }}
              />
            ) : (
              <ClosedOption
                option={o}
                index={i}
                readOnly={readOnly}
                problem={draft.showErrors ? draft.problems[o.key] : undefined}
                grip={readOnly ? undefined : reorder.handle(i, o.name || `option ${i + 1}`)}
                onOpen={() => openOption(o.key)}
              />
            )}
          </li>
        ))}
      </ul>
      {!readOnly && options.length < MAX_OPTIONS && (
        <div className="border-t border-border px-3 py-2.5">
          <button
            type="button"
            onClick={addOption}
            className="flex items-center gap-1.5 text-sm font-medium text-primary hover:underline disabled:opacity-50"
          >
            <Plus aria-hidden className="size-4" /> Add another option
          </button>
        </div>
      )}
    </div>
  );
}

type GripProps = ReturnType<ReturnType<typeof useReorder>["handle"]>;

function LinkedBadge() {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary"
      title="Values come from the product category's standard list"
    >
      <Link2 aria-hidden className="size-3" /> Linked to category
    </span>
  );
}

const lower = (s: string) => s.trim().toLowerCase();

function Grip({ props }: { props?: GripProps }) {
  if (!props) return <span className="w-5" aria-hidden />;
  return (
    <button
      type="button"
      {...props}
      className="flex h-8 w-5 shrink-0 cursor-grab items-center justify-center rounded text-fg-subtle hover:text-fg active:cursor-grabbing"
    >
      <GripVertical aria-hidden className="size-4" />
    </button>
  );
}

function ClosedOption({
  option,
  index,
  readOnly,
  problem,
  grip,
  onOpen,
}: {
  option: DraftOption;
  index: number;
  readOnly: boolean;
  problem?: string;
  grip?: GripProps;
  onOpen: () => void;
}) {
  const color = isColorOption(option.name);
  const values = option.values.filter((v) => v.value.trim());
  return (
    <div className="flex items-start gap-2 px-3 py-3">
      <Grip props={grip} />
      <button
        type="button"
        onClick={onOpen}
        disabled={readOnly}
        aria-label={readOnly ? undefined : `Edit ${option.name || `option ${index + 1}`}`}
        className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-md text-left enabled:hover:opacity-80"
      >
        <span className="flex items-center gap-1.5 text-sm font-semibold text-fg">
          {option.name || <span className="text-fg-subtle">Option {index + 1}</span>}
          {option.linked && <LinkedBadge />}
        </span>
        <span className="flex flex-wrap gap-1.5">
          {values.map((v) => {
            const sw = color ? swatchFor(v.value, v.swatch) : undefined;
            return (
              <span
                key={v.key}
                className="inline-flex items-center gap-1.5 rounded-md bg-surface-sunken px-2 py-0.5 text-xs text-fg"
              >
                {sw && <Swatch color={sw} />}
                {v.value}
              </span>
            );
          })}
        </span>
        {problem && <span className="text-xs text-danger">{problem}</span>}
      </button>
    </div>
  );
}

function OpenOption({
  option,
  index,
  draft,
  attributes,
  takenNames,
  grip,
  onChange,
  onDone,
  onDelete,
}: {
  option: DraftOption;
  index: number;
  draft: VariantDraftState;
  attributes: TaxonomyAttribute[];
  takenNames: string[];
  grip: GripProps;
  onChange: (fn: (o: DraftOption) => DraftOption) => void;
  onDone: () => boolean;
  onDelete: () => void;
}) {
  const id = useId();
  const [tried, setTried] = useState(false);
  const suggestions = useOptionSuggestions(option.name, attributes, takenNames);
  const color = isColorOption(option.name);
  const reorder = useReorder((from, to) =>
    onChange((o) => {
      // The trailing empty row stays last.
      const last = o.values.length - 1;
      if (from === last || to === last) return o;
      return { ...o, values: move(o.values, from, to) };
    }),
  );
  const used = new Set(option.values.map((v) => v.value.trim().toLowerCase()));
  /** The category attribute this option follows (when the category is known). */
  const attr = option.linked ? attributes.find((a) => a.handle === option.linked) : undefined;
  const standard = new Map(attr?.values.map((v) => [lower(v), v]) ?? []);
  // A colour of the merchant's own (with a picked swatch) is allowed next to the list's.
  const notInList = attr
    ? option.values.filter((v) => v.value.trim() && !standard.has(lower(v.value)) && !v.swatch)
    : [];
  const linkedProblem = notInList.length
    ? `${notInList.map((v) => `"${v.value.trim()}"`).join(", ")} ${notInList.length === 1 ? "isn't" : "aren't"} in the category's ${attr!.name} list. Choose from the list${color ? ", add it as a color of your own" : ""}, or unlink the option to use your own values.`
    : undefined;
  /** The value whose colour is being added or changed (key null: not added yet). */
  const [colorFor, setColorFor] = useState<{
    key: string | null;
    name: string;
    hex?: string | null;
    editing: boolean;
  } | null>(null);
  const library = useStoreColors();
  const saveColor = useSaveStoreColor();
  /** The store's colour library by lower-case name. */
  const colors = useMemo(
    () => new Map((library.data ?? []).map((c) => [lower(c.name), c])),
    [library.data],
  );
  /** A value's swatch: its own, the store's colour by that name, or its name's. */
  const swatchOfValue = (value: string, own?: string | null) =>
    swatchFor(value, own ?? colors.get(lower(value))?.hex);
  const libraryHex = (value: string) => (color ? colors.get(lower(value))?.hex : undefined);

  /** The list: the store's colours first, then the standard ones (Shopify's "Default entries"). */
  const listed = attr ? attr.values : suggestions.values;
  const groups: SuggestionGroup[] = useMemo(() => {
    if (!color) return [{ items: listed }];
    const mine = [...colors.values()].map((c) => c.name);
    const own = new Set(mine.map(lower));
    return [
      { label: "Your colors", items: mine },
      {
        label: attr ? `${attr.name} values` : "Standard colors",
        items: listed.filter((s) => !own.has(lower(s))),
      },
    ];
  }, [color, colors, listed, attr]);
  const inList = (t: string) => groups.some((g) => g.items.some((s) => lower(s) === lower(t)));
  const spelled = (t: string) =>
    groups.flatMap((g) => g.items).find((s) => lower(s) === lower(t)) ?? t;
  const problem =
    (tried || draft.showErrors ? draft.problems[option.key] : undefined) ?? linkedProblem;

  /**
   * Picking a category attribute's name links the option (like Shopify's category
   * metafields): its values then come from the standard list, with their spelling.
   */
  const setName = (name: string) =>
    onChange((o) => {
      const match = attributes.find((a) => lower(a.name) === lower(name));
      const fits =
        match &&
        o.values.every(
          (v) => !v.value.trim() || match.values.some((x) => lower(x) === lower(v.value)),
        );
      if (match && fits && !o.linked) {
        const spell = new Map(match.values.map((x) => [lower(x), x]));
        return {
          ...o,
          name: match.name,
          linked: match.handle,
          values: o.values.map((v) => ({ ...v, value: spell.get(lower(v.value)) ?? v.value })),
        };
      }
      // A different name breaks the link.
      const keep = o.linked && match?.handle === o.linked;
      return { ...o, name, linked: keep ? o.linked : null };
    });
  const valueInputs = useRef<(HTMLInputElement | null)[]>([]);

  const setValue = (key: string, value: string, swatch?: string) =>
    onChange((o) =>
      withTrailing(
        {
          ...o,
          values: o.values.map((v) =>
            v.key === key
              ? {
                  ...v,
                  value,
                  // A colour the store already picked for this name comes along.
                  swatch: swatch ?? libraryHex(value) ?? v.swatch,
                }
              : v,
          ),
        },
        draft.newValue,
      ),
    );

  /** Adds values before the empty last row, skipping ones the option has. */
  const addValues = (names: string[], hex?: string) =>
    onChange((o) => {
      const last = o.values[o.values.length - 1];
      const blank = last && !last.value.trim();
      const rest = blank ? o.values.slice(0, -1) : o.values;
      const have = new Set(rest.map((v) => lower(v.value)));
      const add: DraftValue[] = [];
      for (const raw of names) {
        const n = raw.trim();
        if (!n || have.has(lower(n))) continue;
        have.add(lower(n));
        add.push({ ...draft.newValue(), value: n, swatch: hex ?? libraryHex(n) });
      }
      if (!add.length) return o;
      return { ...o, values: [...rest, ...add, blank ? last : draft.newValue()] };
    });
  const removeValue = (name: string) =>
    onChange((o) => ({
      ...o,
      values: o.values.filter(
        (v, i) => i === o.values.length - 1 || lower(v.value) !== lower(name),
      ),
    }));

  /** The add field: what's typed searches the list, and becomes a value on Enter or on leaving. */
  const [addText, setAddText] = useState("");
  /** Something was ticked since the last keystroke: the text was a search, not a value. */
  const searched = useRef(false);
  const commitTyped = () => {
    const t = addText.trim();
    setAddText("");
    if (t && !searched.current) addValues([spelled(t)]);
    searched.current = false;
  };

  /** The values, without the empty last row (the add field stands in for it). */
  const rows =
    option.values.length && !option.values[option.values.length - 1]!.value.trim()
      ? option.values.slice(0, -1)
      : option.values;

  const dupes = new Set<string>();
  {
    const seen = new Set<string>();
    for (const v of option.values) {
      const k = v.value.trim().toLowerCase();
      if (k && seen.has(k)) dupes.add(v.key);
      seen.add(k);
    }
  }

  return (
    <div className="flex gap-2 px-3 py-3">
      <Grip props={grip} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-name`} className="text-sm text-fg">
            Option name
          </label>
          <SuggestInput
            id={`${id}-name`}
            value={option.name}
            onChange={setName}
            suggestions={suggestions.names}
            placeholder={suggestions.names[0] ?? "Size"}
            autoFocus={!option.name}
          />
          {option.linked && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
              <LinkedBadge />
              <span>Values come from the category&apos;s standard list.</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                onClick={() => onChange((o) => ({ ...o, linked: null }))}
              >
                <Unlink aria-hidden className="size-3" /> Unlink
              </button>
            </div>
          )}
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-sm text-fg">Option values</legend>
          <ul className="flex flex-col gap-1.5">
            {rows.map((v, i) => {
              const sw = color ? swatchOfValue(v.value, v.swatch) : undefined;
              return (
                <li
                  key={v.key}
                  {...reorder.target(i)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md",
                    reorder.over === i && "bg-primary/5",
                  )}
                >
                  <Grip props={reorder.handle(i, v.value || `value ${i + 1}`)} />
                  <div className="relative min-w-0 flex-1">
                    {color && (
                      <button
                        type="button"
                        aria-label={`${sw ? "Change" : "Pick"} the color for ${v.value || `value ${i + 1}`}`}
                        title={sw ? "Change color" : "Pick a color"}
                        onClick={() =>
                          setColorFor({
                            key: v.key,
                            name: v.value,
                            hex: v.swatch ?? sw,
                            editing: true,
                          })
                        }
                        className="absolute top-1/2 left-1.5 z-10 flex size-5 -translate-y-1/2 items-center justify-center rounded-full hover:ring-2 hover:ring-primary/30"
                      >
                        {sw ? <Swatch color={sw} /> : <EmptySwatch />}
                      </button>
                    )}
                    <SuggestInput
                      id={`${id}-v-${v.key}`}
                      value={v.value}
                      onChange={(value) => setValue(v.key, value)}
                      groups={groups.map((g) => ({
                        ...g,
                        items: g.items.filter(
                          (s) => !used.has(lower(s)) || lower(s) === lower(v.value),
                        ),
                      }))}
                      swatch={color ? (s) => swatchOfValue(s) : undefined}
                      create={
                        color
                          ? {
                              // A name with no colour yet: add it with one.
                              label: (t) =>
                                t && !swatchOfValue(t, v.swatch) ? `Add color “${t}”` : null,
                              onPick: (t) => setColorFor({ key: v.key, name: t, editing: false }),
                            }
                          : undefined
                      }
                      readOnly={Boolean(attr) && standard.has(lower(v.value))}
                      aria-label={`Value ${i + 1}`}
                      aria-invalid={
                        dupes.has(v.key) || notInList.some((x) => x.key === v.key) || undefined
                      }
                      maxLength={80}
                      className={color ? "pl-8" : undefined}
                      ref={(el: HTMLInputElement | null) => {
                        valueInputs.current[i] = el;
                      }}
                      onKeyDown={(e) => {
                        // Enter moves to the next value row (like Shopify), never submits.
                        if (e.key === "Enter") {
                          e.preventDefault();
                          valueInputs.current[i + 1]?.focus();
                        }
                      }}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${v.value || `value ${i + 1}`}`}
                    onClick={() =>
                      onChange((o) => ({ ...o, values: o.values.filter((x) => x.key !== v.key) }))
                    }
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              );
            })}
            <li className="flex items-center gap-1.5">
              <span className="w-5" aria-hidden />
              <div className="relative min-w-0 flex-1">
                <SuggestInput
                  id={`${id}-add`}
                  value={addText}
                  onChange={(t) => {
                    searched.current = false;
                    setAddText(t);
                  }}
                  groups={groups}
                  listLabel={`${option.name || "Option"} values`}
                  multi={{
                    checked: (s) => used.has(lower(s)),
                    toggle: (s) => {
                      if (addText.trim()) searched.current = true;
                      if (used.has(lower(s))) removeValue(s);
                      else addValues([s]);
                    },
                  }}
                  swatch={color ? (s) => swatchOfValue(s) : undefined}
                  create={
                    color
                      ? {
                          // Always there, like Shopify's "Add new Color".
                          label: (t) =>
                            !t ? "Add new color" : inList(t) ? null : `Add color “${t}”`,
                          onPick: (t) => {
                            setAddText("");
                            setColorFor({ key: null, name: t, editing: false });
                          },
                        }
                      : {
                          label: (t) =>
                            t && !inList(t) && !used.has(lower(t)) ? `Add “${t}”` : null,
                          onPick: (t) => {
                            setAddText("");
                            addValues([t]);
                          },
                        }
                  }
                  readOnly={false}
                  placeholder={color ? "Search or add colors" : "Add another value"}
                  aria-label={`Add a value to ${option.name || "option"}`}
                  maxLength={80}
                  ref={(el: HTMLInputElement | null) => {
                    valueInputs.current[rows.length] = el;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitTyped();
                    }
                  }}
                  onBlur={commitTyped}
                />
              </div>
              <span className="w-8" aria-hidden />
            </li>
          </ul>
        </fieldset>

        {problem && (
          <p role="alert" className="text-xs text-danger">
            {problem}
          </p>
        )}

        <div className="flex items-center justify-between">
          <Button
            variant="secondary"
            size="sm"
            className="text-danger"
            onClick={onDelete}
            aria-label={`Delete ${option.name || `option ${index + 1}`}`}
          >
            Delete
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setTried(true);
              if (!linkedProblem) onDone();
            }}
          >
            Done
          </Button>
        </div>
      </div>
      <ColorDialog
        open={!!colorFor}
        initial={{
          name: colorFor?.name ?? "",
          hex: colorFor?.hex ?? colors.get(lower(colorFor?.name ?? ""))?.hex,
          base_colors: colors.get(lower(colorFor?.name ?? ""))?.base_colors,
        }}
        editing={colorFor?.editing}
        onClose={() => setColorFor(null)}
        onSave={async (entry) => {
          if (!colorFor) return;
          const name = colorFor.editing ? colorFor.name : entry.name;
          // Saved to the store's colours straight away, so other products get it too.
          const existing = colors.get(lower(name));
          try {
            if (existing)
              await saveColor.mutateAsync({
                kind: "update",
                id: existing.id,
                body: { hex: entry.hex, base_colors: entry.base_colors },
              });
            else
              await saveColor.mutateAsync({
                kind: "create",
                body: { name, hex: entry.hex, base_colors: entry.base_colors },
              });
          } catch (e) {
            return e instanceof ApiError ? e.message : "Couldn't save the color. Try again.";
          }
          if (colorFor.key) setValue(colorFor.key, name, entry.hex);
          else addValues([name], entry.hex);
          setColorFor(null);
        }}
      />
    </div>
  );
}
