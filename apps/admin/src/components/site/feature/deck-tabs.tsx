"use client";

import { useState } from "react";

/**
 * The three selectable items on the left of the "Sandstone Card Deck": the
 * chosen one gets the ember rule, the others stay muted until picked.
 */
export function DeckTabs({ tabs }: { tabs: { title: string; text: string }[] }) {
  const [active, setActive] = useState(0);
  return (
    <ul className="flex flex-col">
      {tabs.map((t, i) => {
        const on = i === active;
        return (
          <li key={t.title}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => setActive(i)}
              onMouseEnter={() => setActive(i)}
              className={`flex w-full flex-col gap-1.5 py-3.5 pl-[18px] text-left transition-colors ${
                on
                  ? "border-l-[3px] border-ember"
                  : "border-l border-[#e0e0e0] hover:border-fg-muted"
              }`}
            >
              <span
                className={`font-display text-xl font-bold leading-6 transition-colors ${on ? "text-fg" : "text-[#8f8f8f]"}`}
              >
                {t.title}
              </span>
              <span className="text-[15px] leading-[22px] text-[#5c5c5c]">{t.text}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
