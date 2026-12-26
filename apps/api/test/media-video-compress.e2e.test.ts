import { createHash, randomBytes } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED_STORES } from "@cartforge/database/seed";
import { VideoCompressorService } from "../src/media/video-compressor.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { STORAGE_DRIVER, type StorageDriver } from "../src/storage/storage.driver";
import { api, createTestApp, login, RUN, type Session } from "./app";
import { makeClip, probe } from "./video-clips";

const MAIN = SEED_STORES.main.id;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

describe("background video compression", () => {
  let app: INestApplication;
  let session: Session;
  let prisma: PrismaService;

  const upload = async (video: Buffer) => {
    const poster = await sharp({
      create: { width: 640, height: 360, channels: 3, background: { r: 20, g: 90, b: 160 } },
    })
      .jpeg()
      .toBuffer();
    const res = await request(app.getHttpServer())
      .post("/api/v1/media/videos")
      .set("Cookie", session.cookies)
      .set("X-Store-Id", MAIN)
      .set("X-CSRF-Token", session.csrf)
      .field("filename", `big-${RUN}.mp4`)
      .field("mime_type", "video/mp4")
      .field("checksum_sha256", sha(video))
      .field("width", 2560)
      .field("height", 1440)
      .field("duration_ms", 2000)
      .attach("poster", poster, "poster.jpg")
      .attach("file", video, "big.mp4")
      .expect(201);
    // Compression waits a minute after upload (the upload may still be in use); skip that here.
    await prisma.mediaAsset.update({
      where: { id: res.body.data.id },
      data: { created_at: new Date(Date.now() - 5 * 60_000) },
    });
    return res.body.data.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    session = await login(app, "catalog@cartforge.test");
  });
  afterAll(async () => {
    await app.close();
  });

  it("replaces a big upload with a smaller 1080p copy that everyone is served", async () => {
    const big = makeClip(2560, 1440);
    const id = await upload(big);
    const before = await prisma.mediaAsset.findUniqueOrThrow({ where: { id } });

    await app.get(VideoCompressorService).drain(5 * 60_000);

    const after = await prisma.mediaAsset.findUniqueOrThrow({ where: { id } });
    expect(after.compressed_at).not.toBeNull();
    expect(after.original_size_bytes).toBe(big.length);
    expect(after.size_bytes).toBeLessThan(big.length / 2);
    expect(after.mime_type).toBe("video/mp4");
    expect(after.storage_key).toMatch(/\/compressed\.mp4$/);

    const storage = app.get<StorageDriver>(STORAGE_DRIVER);
    const file = await storage.read(after.storage_key);
    expect(probe(file!)).toEqual({ width: 1920, height: 1080, codec: "h264" });
    // The big upload is gone from storage; the admin now hands out the small file.
    expect(await storage.read(before.storage_key)).toBeNull();
    const media = api(app, session, MAIN);
    const listed = await media.get("/media?type=video&page_size=100").expect(200);
    const row = listed.body.data.find((m: { id: string }) => m.id === id);
    expect(row.video_url).toBe(after.url);

    // The same upload again is still recognised (the checksum is the upload's, kept as it was).
    const again = await media
      .post("/media/videos/uploads", {
        filename: "big.mp4",
        mime_type: "video/mp4",
        size_bytes: big.length,
        checksum_sha256: sha(big),
      })
      .expect(200);
    expect(again.body.data.asset.id).toBe(id);
  }, 180_000);

  it("keeps a file that ffmpeg can't read, and doesn't try it again", async () => {
    const junk = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from("ftypmp42", "latin1"),
      randomBytes(4096), // unique each run, so it is never matched to an earlier upload
    ]);
    const id = await upload(junk);
    await app.get(VideoCompressorService).drain(60_000);
    const a = await prisma.mediaAsset.findUniqueOrThrow({ where: { id } });
    expect(a.compress_failed_at).not.toBeNull();
    expect(a.compressed_at).toBeNull();
    expect(a.size_bytes).toBe(junk.length);
  }, 60_000);
});
