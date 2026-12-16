"use client";

import { useRef } from "react";
import type { StorefrontReview } from "@cartforge/types";

type ReviewMedia = StorefrontReview["media"][number];

/** A photo (opens full size) or a video (plays in a dialog over the page). */
export function MediaThumb({
  m,
  by,
  className,
}: {
  m: ReviewMedia;
  by: string;
  className: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const img = (
    <img
      src={m.thumbnail_url ?? m.url}
      alt={m.alt ?? (m.video_url ? `Video from ${by}` : `Photo from ${by}`)}
      loading="lazy"
      className={className}
    />
  );
  if (!m.video_url)
    return (
      <a href={m.url} target="_blank" rel="noreferrer" className="block">
        {img}
      </a>
    );
  return (
    <>
      <button
        type="button"
        className="relative block"
        aria-label={`Play video from ${by}`}
        onClick={() => {
          dialog.current?.showModal();
          void player.current?.play().catch(() => {});
        }}
      >
        {img}
        <span
          aria-hidden
          className="absolute inset-0 grid place-items-center text-xl text-white drop-shadow"
        >
          ▶
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-label={`Video from ${by}`}
        className="m-auto w-[min(56rem,92vw)] rounded-[var(--sf-card-radius)] bg-bg p-0 backdrop:bg-black/70"
        onClose={() => player.current?.pause()}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      >
        <video
          ref={player}
          src={m.video_url}
          poster={m.url}
          controls
          playsInline
          preload="none"
          className="block max-h-[80vh] w-full bg-black"
        />
        <form method="dialog" className="flex justify-end p-2">
          <button type="submit" className="sf-button" data-variant="outline">
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
