"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import type { ReviewMediaView } from "@cartforge/types";
import { Button, Dialog } from "@cartforge/ui";

/** A review's photos and videos as thumbnails; one opens the viewer (arrow keys move). */
export function ReviewMedia({ media, author }: { media: ReviewMediaView[]; author: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!media.length) return null;
  return (
    <>
      <ul aria-label="Photos and videos" className="flex flex-wrap gap-2">
        {media.map((m, i) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              className="relative block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              aria-label={`${m.video_url ? "Play video" : "View photo"} ${i + 1} of ${media.length} from ${author}`}
            >
              <img
                src={m.thumbnail_url ?? m.url}
                alt=""
                className="size-16 rounded-lg border border-border object-cover"
              />
              {m.video_url && (
                <span
                  aria-hidden
                  className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/30 text-white"
                >
                  <Play className="size-5 fill-current" />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {open !== null && (
        <Viewer
          media={media}
          index={open}
          author={author}
          onMove={setOpen}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function Viewer({
  media,
  index,
  author,
  onMove,
  onClose,
}: {
  media: ReviewMediaView[];
  index: number;
  author: string;
  onMove: (i: number) => void;
  onClose: () => void;
}) {
  const m = media[index]!;
  const many = media.length > 1;
  const go = (d: number) => onMove((index + d + media.length) % media.length);
  useEffect(() => {
    if (!many) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`From ${author}`}
      description={many ? `${index + 1} of ${media.length}` : undefined}
      className="max-w-3xl"
    >
      <div className="flex items-center justify-center rounded-lg bg-surface-sunken">
        {m.video_url ? (
          <video
            key={m.id}
            src={m.video_url}
            poster={m.url}
            controls
            playsInline
            className="max-h-[70vh] w-full rounded-lg"
          />
        ) : (
          <img
            src={m.url}
            alt={m.alt ?? `Photo from ${author}`}
            className="max-h-[70vh] w-auto rounded-lg object-contain"
          />
        )}
      </div>
      {many && (
        <div className="mt-3 flex justify-between">
          <Button variant="secondary" size="sm" onClick={() => go(-1)}>
            <ChevronLeft aria-hidden />
            Previous
          </Button>
          <Button variant="secondary" size="sm" onClick={() => go(1)}>
            Next
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </Dialog>
  );
}
