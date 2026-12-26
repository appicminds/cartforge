import { describe, expect, it } from "vitest";
import { makeClip, probe } from "../../test/video-clips";
import { compressVideo } from "./video-compressor";

describe("video compression", () => {
  it("shrinks a big landscape video to 1080p and makes it much smaller", async () => {
    const big = makeClip(2560, 1440);
    const small = await compressVideo(big);
    expect(probe(small)).toEqual({ width: 1920, height: 1080, codec: "h264" });
    expect(small.length).toBeLessThan(big.length / 2);
  }, 120_000);

  it("keeps a portrait video upright, its long side at most 1920", async () => {
    const tall = makeClip(1440, 2560, 1);
    expect(probe(await compressVideo(tall))).toEqual({ width: 1080, height: 1920, codec: "h264" });
  }, 120_000);

  it("never enlarges a small video", async () => {
    const tiny = makeClip(640, 360, 1);
    expect(probe(await compressVideo(tiny))).toMatchObject({ width: 640, height: 360 });
  }, 120_000);

  it("rejects a file that isn't a video", async () => {
    await expect(compressVideo(Buffer.from("not a video"))).rejects.toThrow(/ffmpeg failed/);
  });
});
