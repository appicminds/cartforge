import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Longest side of a compressed video: 1080p. Smaller videos keep their size. */
export const VIDEO_MAX_SIDE = 1920;
/** A compressed copy replaces the upload only when it saves at least this much. */
export const VIDEO_MIN_SAVING = 0.1;
/** One video never runs longer than this; a stuck ffmpeg is stopped. */
export const VIDEO_COMPRESS_TIMEOUT_MS = 20 * 60_000;

export class VideoCompressError extends Error {}

/**
 * ffmpeg arguments: H.264 + AAC in an MP4 that plays in every browser and phone, the
 * longest side at most VIDEO_MAX_SIDE (never enlarged), sides kept even (H.264 needs it),
 * metadata dropped, and "faststart" so playback begins before the whole file arrives.
 * Two threads, so a compression never takes the whole server.
 */
export function ffmpegArgs(input: string, output: string): string[] {
  const m = VIDEO_MAX_SIDE;
  const fit =
    `scale='if(gte(iw,ih),min(${m},iw),-2)':'if(gte(iw,ih),-2,min(${m},ih))',` +
    `scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-y",
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-map_metadata",
    "-1",
    "-vf",
    fit,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "26",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "-threads",
    "2",
    output,
  ];
}

/** Compresses one video. Runs ffmpeg at the lowest CPU priority, so stores stay fast. */
export async function compressVideo(input: Buffer, ffmpeg = "ffmpeg"): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "cf-video-"));
  try {
    const src = join(dir, "in");
    const out = join(dir, "out.mp4");
    await writeFile(src, input);
    await run("nice", ["-n", "19", ffmpeg, ...ffmpegArgs(src, out)]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d: Buffer) => {
      if (err.length < 4000) err += d.toString();
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), VIDEO_COMPRESS_TIMEOUT_MS);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new VideoCompressError(`Couldn't start ffmpeg: ${e.message}`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else
        reject(
          new VideoCompressError(
            signal ? `ffmpeg stopped (${signal})` : `ffmpeg failed (${code}): ${err.trim()}`,
          ),
        );
    });
  });
}
