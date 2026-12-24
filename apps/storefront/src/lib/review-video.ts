"use client";

import { REVIEW_VIDEO_MAX_BYTES, REVIEW_VIDEO_MAX_SECONDS } from "@cartforge/types";

/** Where the review is written: the email link (token) or the product page (handle). */
export type ReviewVideoTarget = { token: string } | { product_handle: string };

export interface ReviewVideo {
  id: string;
  poster_url: string;
  duration_ms: number | null;
}

export class VideoUploadError extends Error {}

const TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export const isVideo = (f: File) => TYPES.includes(f.type) || /\.(mp4|m4v|webm|mov)$/i.test(f.name);

const mimeOf = (f: File) =>
  TYPES.includes(f.type)
    ? f.type
    : /\.webm$/i.test(f.name)
      ? "video/webm"
      : /\.mov$/i.test(f.name)
        ? "video/quicktime"
        : "video/mp4";

const unplayable = () =>
  new VideoUploadError("We can't play this video. Try an MP4 from your phone's camera.");

/** Length, size and a cover frame, read in the browser (the server doesn't decode video). */
async function inspect(
  file: File,
): Promise<{ width: number; height: number; duration_ms: number; poster: Blob }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(unplayable());
      setTimeout(() => reject(unplayable()), 20_000);
    });
    if (!v.videoWidth || !v.videoHeight) throw unplayable();
    const duration = Number.isFinite(v.duration) ? v.duration : 0;
    const at = Math.min(1, duration / 4);
    if (at > 0)
      await new Promise<void>((resolve) => {
        v.onseeked = () => resolve();
        v.currentTime = at;
        setTimeout(resolve, 5_000);
      });
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext("2d")!.drawImage(v, 0, 0, canvas.width, canvas.height);
    const poster = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(unplayable())), "image/jpeg", 0.85),
    );
    return {
      width: v.videoWidth,
      height: v.videoHeight,
      duration_ms: Math.round(duration * 1000),
      poster,
    };
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type ApiBody<T> = { data?: T; error?: { message?: string; fields?: { message?: string }[] } };

function failure(status: number, body: ApiBody<unknown> | null): VideoUploadError {
  if (status === 429) return new VideoUploadError("Too many uploads. Please try again later.");
  if (status === 413) return new VideoUploadError("Videos can be up to 100 MB.");
  return new VideoUploadError(
    body?.error?.fields?.[0]?.message ??
      body?.error?.message ??
      "We couldn't upload your video. Please try again.",
  );
}

/** Multipart POST with upload progress (fetch can't report it). */
function postForm<T>(
  url: string,
  form: FormData,
  signal: AbortSignal,
  onProgress: (f: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: ApiBody<T> | null = null;
      try {
        body = JSON.parse(xhr.responseText) as ApiBody<T>;
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.data) resolve(body.data);
      else reject(failure(xhr.status, body));
    };
    xhr.onerror = () =>
      reject(new VideoUploadError("Upload failed. Check your connection and try again."));
    xhr.onabort = () => reject(new VideoUploadError("Upload cancelled."));
    signal.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

/**
 * Checks a review video (up to 60 seconds, 100 MB), uploads it and returns the id the
 * review names as video_id. On the hosted site the file goes straight to storage.
 */
export async function uploadReviewVideo(
  file: File,
  target: ReviewVideoTarget,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<ReviewVideo> {
  if (!isVideo(file)) throw new VideoUploadError("Choose an MP4, WebM or MOV video.");
  if (file.size > REVIEW_VIDEO_MAX_BYTES) throw new VideoUploadError("Videos can be up to 100 MB.");
  const meta = await inspect(file);
  if (meta.duration_ms > REVIEW_VIDEO_MAX_SECONDS * 1000 + 500)
    throw new VideoUploadError(`Videos can be up to ${REVIEW_VIDEO_MAX_SECONDS} seconds long.`);
  const mime = mimeOf(file);
  const checksum = await sha256Hex(file);
  const filename = file.name.slice(0, 255) || "video";

  const res = await fetch("/api/review-videos/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      filename,
      mime_type: mime,
      size_bytes: file.size,
      checksum_sha256: checksum,
      ...target,
    }),
    signal,
  }).catch(() => {
    throw new VideoUploadError("Upload failed. Check your connection and try again.");
  });
  const start = (await res.json().catch(() => null)) as ApiBody<{
    upload:
      | { strategy: "vercel-blob"; pathname: string; client_token: string }
      | { strategy: "api" }
      | null;
  }> | null;
  if (!res.ok || !start?.data) throw failure(res.status, start);

  const form = new FormData();
  form.append("filename", filename);
  form.append("mime_type", mime);
  form.append("checksum_sha256", checksum);
  form.append("width", String(meta.width));
  form.append("height", String(meta.height));
  form.append("duration_ms", String(meta.duration_ms));
  for (const [k, v] of Object.entries(target)) form.append(k, v);
  form.append("poster", meta.poster, "poster.jpg");

  const upload = start.data.upload;
  if (upload?.strategy === "vercel-blob") {
    const { put } = await import("@vercel/blob/client");
    try {
      await put(upload.pathname, file, {
        access: "public",
        token: upload.client_token,
        contentType: mime,
        multipart: file.size > 20 * 1024 * 1024,
        abortSignal: signal,
        onUploadProgress: (p) => onProgress((p.loaded / p.total) * 0.97),
      });
    } catch {
      if (signal.aborted) throw new VideoUploadError("Upload cancelled.");
      throw new VideoUploadError("Upload failed. Check your connection and try again.");
    }
    const v = await postForm<ReviewVideo>("/api/review-videos", form, signal, () => {});
    onProgress(1);
    return v;
  }
  // Already stored (the same file) or stored by the API: the file goes with the form.
  if (upload?.strategy === "api") form.append("file", file, filename);
  return postForm<ReviewVideo>("/api/review-videos", form, signal, onProgress);
}
