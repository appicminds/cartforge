"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { ReviewView } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { Button, Dialog } from "@cartforge/ui";
import { useApp } from "@/lib/apps";
import { useSession } from "@/lib/session";

export const SHARE_TEMPLATES = ["light", "dark", "colour"] as const;
export type ShareTemplate = (typeof SHARE_TEMPLATES)[number];
const TEMPLATE_LABEL: Record<ShareTemplate, string> = {
  light: "Light",
  dark: "Dark",
  colour: "Your colour",
};
export const SHARE_SIZES = {
  square: { w: 1080, h: 1080, label: "Square (1080 × 1080)" },
  wide: { w: 1920, h: 1080, label: "Wide (1920 × 1080)" },
} as const;
export type ShareSize = keyof typeof SHARE_SIZES;

const DEFAULT_COLOUR = "#1f4e79";

/** Dark text on light colours, white on dark ones. */
function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.4 ? "#111111" : "#ffffff";
}

/** What the image quotes: the first highlight, else the review (shortened), else its title. */
export function shareQuote(r: ReviewView): string {
  const text = (r.highlights[0]?.text ?? r.body.replace(/\s+/g, " ").trim()) || r.title || "";
  if (text.length <= 220) return text;
  const cut = text.slice(0, 220);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 150 ? cut.lastIndexOf(" ") : 220)}…`;
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws the share image. Exported for the preview and the download alike. */
export function drawShareImage(
  canvas: HTMLCanvasElement,
  opts: {
    template: ShareTemplate;
    size: ShareSize;
    quote: string;
    rating: number;
    author: string;
    product: string;
    store: string;
    colour: string;
    star: string;
  },
) {
  const { w, h } = SHARE_SIZES[opts.size];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const bg =
    opts.template === "light" ? "#ffffff" : opts.template === "dark" ? "#141414" : opts.colour;
  const ink =
    opts.template === "light" ? "#141414" : opts.template === "dark" ? "#ffffff" : inkOn(bg);
  const muted = ink === "#ffffff" ? "rgba(255,255,255,0.72)" : "rgba(20,20,20,0.62)";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (opts.template === "light") {
    ctx.fillStyle = opts.colour;
    ctx.fillRect(0, 0, w, 18);
  }

  const pad = Math.round(Math.min(w, h) * 0.1);
  const font = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  // Stars.
  ctx.fillStyle = opts.template === "colour" ? ink : opts.star;
  const sr = Math.round(h * 0.032);
  for (let i = 0; i < 5; i++) {
    ctx.globalAlpha = i < Math.round(opts.rating) ? 1 : 0.25;
    star(ctx, pad + sr + i * sr * 2.5, pad + sr, sr);
  }
  ctx.globalAlpha = 1;

  // The quote, as large as fits.
  const top = pad + sr * 2 + h * 0.06;
  const bottom = h - pad - h * 0.16;
  const width = w - pad * 2;
  let size = Math.round(h * 0.075);
  let lines: string[] = [];
  for (; size > 24; size -= 2) {
    ctx.font = `600 ${size}px ${font}`;
    lines = wrap(ctx, `“${opts.quote}”`, width);
    if (lines.length * size * 1.3 <= bottom - top) break;
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, pad, top + i * size * 1.3));

  // Who, what and where.
  ctx.font = `600 ${Math.round(h * 0.034)}px ${font}`;
  ctx.fillText(opts.author, pad, h - pad - h * 0.09);
  ctx.font = `400 ${Math.round(h * 0.028)}px ${font}`;
  ctx.fillStyle = muted;
  const about = `on ${opts.product}`;
  ctx.fillText(about.length > 60 ? `${about.slice(0, 59)}…` : about, pad, h - pad - h * 0.04);
  ctx.textAlign = "right";
  ctx.font = `600 ${Math.round(h * 0.03)}px ${font}`;
  ctx.fillStyle = ink;
  ctx.fillText(opts.store, w - pad, h - pad - h * 0.04);
  ctx.textAlign = "left";
}

/** "Share image": the review as a picture for social posts, in three looks and two sizes. */
export function ShareImageDialog({
  review,
  open,
  onClose,
}: {
  review: ReviewView;
  open: boolean;
  onClose: () => void;
}) {
  const id = useId();
  const store = useSession().store?.store_name ?? "";
  const settings = useApp("reviews").data?.settings as ReviewsSettings | null | undefined;
  const colour = settings?.brand_color ?? DEFAULT_COLOUR;
  const starColour = settings?.star_color ?? "#f5a623";
  const [template, setTemplate] = useState<ShareTemplate>("light");
  const [size, setSize] = useState<ShareSize>("square");
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const quote = shareQuote(review);

  const draw = (el: HTMLCanvasElement) =>
    drawShareImage(el, {
      template,
      size,
      quote,
      rating: review.rating,
      author: review.author_name,
      product: review.product.title,
      store,
      colour,
      star: starColour,
    });

  useEffect(() => {
    if (open && canvas.current) draw(canvas.current);
  });

  const download = () => {
    const el = document.createElement("canvas");
    draw(el);
    el.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      const who = review.author_name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      a.download = `review-${who || "customer"}-${size}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  };

  const choice = <T extends string>(
    name: string,
    legend: string,
    items: readonly T[],
    label: (v: T) => string,
    value: T,
    set: (v: T) => void,
  ) => (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-fg">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {items.map((v) => (
          <label
            key={v}
            className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${
              value === v ? "border-primary bg-primary-subtle/40" : "border-border"
            }`}
          >
            <input
              type="radio"
              name={`${id}-${name}`}
              className="size-4 accent-primary"
              checked={value === v}
              onChange={() => set(v)}
            />
            {label(v)}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Share image"
      description="A picture of this review for social posts and ads. It quotes the review's first highlight when it has one."
      className="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={download}>
            <Download aria-hidden />
            Download PNG
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {choice(
          "template",
          "Look",
          SHARE_TEMPLATES,
          (t) => TEMPLATE_LABEL[t],
          template,
          setTemplate,
        )}
        {choice(
          "size",
          "Size",
          Object.keys(SHARE_SIZES) as ShareSize[],
          (s) => SHARE_SIZES[s].label,
          size,
          setSize,
        )}
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Preview: “${quote}” – ${review.author_name}, ${review.rating} stars`}
          className={`w-full rounded-md border border-border ${size === "square" ? "max-w-sm" : ""}`}
        />
      </div>
    </Dialog>
  );
}
