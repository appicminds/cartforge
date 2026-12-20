"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../cn";

const GAP = 4;
const EDGE = 8;

/**
 * A dropdown panel drawn above the page, next to its anchor (a field or a button), so a
 * card or scroll area around the anchor can't cut it off. It follows the anchor as the
 * page scrolls, opens upwards when there isn't room below, and never runs off screen.
 * Inside a <dialog> it is drawn in the dialog, which sits above the page.
 *
 * Click-outside checks have to count the panel too: it isn't inside the anchor's element.
 * Clicks in the panel stop there, so they don't reach the anchor's parents' handlers.
 */
export function Floating({
  anchor,
  open,
  children,
  align = "start",
  matchWidth = true,
  maxHeight = 320,
  className,
  style,
  panelRef,
  onClick,
  onMouseDown,
  ...rest
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  children: ReactNode;
  /** Which edge of the anchor the panel lines up with. */
  align?: "start" | "end";
  /** At least as wide as the anchor. */
  matchWidth?: boolean;
  maxHeight?: number;
  panelRef?: Ref<HTMLDivElement>;
} & HTMLAttributes<HTMLDivElement>) {
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const own = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const el = anchor.current;
    if (!el) return;
    setHost(el.closest("dialog") ?? document.body);
    let frame = 0;
    const place = () => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const below = vh - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const want = Math.min(own.current?.scrollHeight ?? maxHeight, maxHeight);
      const up = below < want && above > below;
      const height = Math.max(80, Math.min(maxHeight, up ? above : below));
      const next: CSSProperties = {
        position: "fixed",
        maxHeight: height,
        minWidth: matchWidth ? r.width : undefined,
        ...(up ? { bottom: vh - r.top + GAP } : { top: r.bottom + GAP }),
      };
      if (align === "end") next.right = Math.max(EDGE, vw - r.right);
      else
        next.left = Math.max(EDGE, Math.min(r.left, vw - EDGE - (own.current?.offsetWidth ?? 0)));
      setPos(next);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    place();
    // Once more after the first paint, when the panel's own size is known.
    schedule();
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [open, anchor, align, matchWidth, maxHeight]);

  if (!open || !host) return null;
  return createPortal(
    <div
      {...rest}
      // React passes events up through a portal to the anchor's parents (a table row that
      // opens on click, say), and they can't tell the click came from this panel.
      onClick={(e) => {
        onClick?.(e);
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        onMouseDown?.(e);
        e.stopPropagation();
      }}
      ref={(node) => {
        own.current = node;
        if (typeof panelRef === "function") panelRef(node);
        else if (panelRef) (panelRef as { current: HTMLDivElement | null }).current = node;
      }}
      style={{ ...(pos ?? { position: "fixed", visibility: "hidden" }), ...style }}
      className={cn(
        "z-(--cf-z-dropdown) overflow-auto rounded-lg border border-border bg-surface p-1 text-fg shadow-lg",
        className,
      )}
    >
      {children}
    </div>,
    host,
  );
}
