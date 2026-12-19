"use client";

import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { GripVertical, Link2, Plus, Trash2, Unlink } from "lucide-react";
import { MAX_OPTIONS } from "@cartforge/validation";
import { Button, cn } from "@cartforge/ui";
import { Swatch } from "@/components/tag-input";
import type { TaxonomyAttribute } from "@/lib/taxonomy";
import type { DraftOption, DraftValue, VariantDraftState } from "./draft";
import { SuggestInput, isColorOption, swatchFor, useOptionSuggestions } from "./option-suggestions";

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
            const sw = color ? swatchFor(v.value) : undefined;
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
  const notInList = attr
    ? option.values.filter((v) => v.value.trim() && !standard.has(lower(v.value)))
    : [];
  const linkedProblem = notInList.length
    ? `${notInList.map((v) => `"${v.value.trim()}"`).join(", ")} ${notInList.length === 1 ? "isn't" : "aren't"} in the category's ${attr!.name} list. Choose from the list, or unlink the option to use your own values.`
    : undefined;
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

  const setValue = (key: string, value: string) =>
    onChange((o) =>
      withTrailing(
        { ...o, values: o.values.map((v) => (v.key === key ? { ...v, value } : v)) },
        draft.newValue,
      ),
    );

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
            {option.values.map((v, i) => {
              const last = i === option.values.length - 1;
              const sw = color ? swatchFor(v.value) : undefined;
              return (
                <li
                  key={v.key}
                  {...reorder.target(i)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md",
                    reorder.over === i && "bg-primary/5",
                  )}
                >
                  {last ? (
                    <span className="w-5" aria-hidden />
                  ) : (
                    <Grip props={reorder.handle(i, v.value || `value ${i + 1}`)} />
                  )}
                  <div className="relative min-w-0 flex-1">
                    {sw && (
                      <span className="pointer-events-none absolute top-1/2 left-2.5 z-10 -translate-y-1/2">
                        <Swatch color={sw} />
                      </span>
                    )}
                    <SuggestInput
                      id={`${id}-v-${v.key}`}
                      value={v.value}
                      onChange={(value) => setValue(v.key, value)}
                      suggestions={(attr ? attr.values : suggestions.values).filter(
                        (s) =>
                          !used.has(s.toLowerCase()) || s.toLowerCase() === v.value.toLowerCase(),
                      )}
                      readOnly={Boolean(attr) && !last && standard.has(lower(v.value))}
                      placeholder={last ? "Add another value" : undefined}
                      aria-label={
                        last ? `Add a value to ${option.name || "option"}` : `Value ${i + 1}`
                      }
                      aria-invalid={
                        dupes.has(v.key) || notInList.some((x) => x.key === v.key) || undefined
                      }
                      maxLength={80}
                      className={sw ? "pl-7" : undefined}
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
                  {last ? (
                    <span className="w-8" aria-hidden />
                  ) : (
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
                  )}
                </li>
              );
            })}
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
    </div>
  );
}
