import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A short, deliberately heavy test clip made with ffmpeg itself. */
export function makeClip(width: number, height: number, seconds = 2): Buffer {
  const dir = mkdtempSync(join(tmpdir(), "cf-clip-"));
  try {
    const out = join(dir, "clip.mp4");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=size=${width}x${height}:rate=30:duration=${seconds}`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${seconds}`,
      "-metadata",
      `comment=${Math.random().toString(36).slice(2)}`,
      "-c:v",
      "libx264",
      "-crf",
      "8",
      "-preset",
      "ultrafast",
      "-c:a",
      "aac",
      "-shortest",
      out,
    ]);
    return readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function probe(video: Buffer): { width: number; height: number; codec: string } {
  const dir = mkdtempSync(join(tmpdir(), "cf-probe-"));
  try {
    const f = join(dir, "v.mp4");
    writeFileSync(f, video);
    const out = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,codec_name",
      "-of",
      "json",
      f,
    ]).toString();
    const s = JSON.parse(out).streams[0];
    return { width: s.width, height: s.height, codec: s.codec_name };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
