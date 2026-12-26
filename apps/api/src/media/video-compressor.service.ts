import { Inject, Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_DRIVER, type StorageDriver } from "../storage/storage.driver";
import { compressVideo, VIDEO_MIN_SAVING } from "./video-compressor";

interface Claimed {
  id: string;
  store_id: string;
  storage_key: string;
  storage_driver: string;
  url: string;
  size_bytes: number;
  checksum_sha256: string;
}

/** How long one cron call keeps compressing before it hands over to the next call. */
const BUDGET_MS = 10 * 60_000;
/** A claim older than this belongs to a worker that stopped: the video is tried again. */
const STALE_CLAIM = "1 hour";

/**
 * Background video compression. Merchants and shoppers may upload big videos; each one is
 * then shrunk to a smaller MP4 (at most 1080p) and the small copy is what everyone is
 * served. One video at a time, at the lowest CPU priority. The claim is taken in the
 * database (FOR UPDATE SKIP LOCKED), so several servers can run this without doing the
 * same video twice.
 */
@Injectable()
export class VideoCompressorService {
  private readonly logger = new Logger(VideoCompressorService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  /** Starts a run in the background unless one is going on this server already. */
  start(): boolean {
    if (this.running) return false;
    this.running = true;
    void this.drain()
      .catch((err) => this.logger.error({ err }, "Video compression run failed"))
      .finally(() => {
        this.running = false;
      });
    return true;
  }

  /** Compresses waiting videos one by one until none are left or the time is up. */
  async drain(budgetMs = BUDGET_MS): Promise<number> {
    const until = Date.now() + budgetMs;
    let done = 0;
    while (Date.now() < until) {
      const video = await this.claim();
      if (!video) break;
      await this.compressOne(video);
      done++;
    }
    return done;
  }

  private async claim(): Promise<Claimed | null> {
    const rows = await this.prisma.$queryRaw<Claimed[]>`
      UPDATE media_assets SET compress_claimed_at = now()
      WHERE id = (
        SELECT id FROM media_assets
        WHERE mime_type LIKE 'video/%' AND compressed_at IS NULL AND compress_failed_at IS NULL
          AND deleted_at IS NULL AND storage_driver = ${this.storage.name}
          AND created_at < now() - interval '1 minute'
          AND (compress_claimed_at IS NULL
               OR compress_claimed_at < now() - ${STALE_CLAIM}::interval)
        ORDER BY created_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, store_id, storage_key, storage_driver, url, size_bytes, checksum_sha256`;
    return rows[0] ?? null;
  }

  private async compressOne(v: Claimed): Promise<void> {
    try {
      const input = await this.storage.read(v.storage_key);
      if (!input) throw new Error("the uploaded file is missing from storage");
      const small = await compressVideo(input);
      if (small.length > input.length * (1 - VIDEO_MIN_SAVING)) {
        // Already small: keep the upload as it is.
        await this.prisma.mediaAsset.update({
          where: { id: v.id },
          data: { compressed_at: new Date(), original_size_bytes: v.size_bytes },
        });
        return;
      }
      const obj = await this.storage.put(
        `stores/${v.store_id}/media/${v.checksum_sha256}/compressed.mp4`,
        small,
        "video/mp4",
      );
      const updated = await this.prisma.mediaAsset.updateMany({
        where: { id: v.id, storage_key: v.storage_key, deleted_at: null },
        data: {
          storage_key: obj.key,
          url: obj.url,
          mime_type: "video/mp4",
          size_bytes: small.length,
          original_size_bytes: v.size_bytes,
          compressed_at: new Date(),
        },
      });
      // Deleted or changed meanwhile: drop the new copy, keep what is there.
      const drop = updated.count
        ? { key: v.storage_key, url: v.url }
        : { key: obj.key, url: obj.url };
      await this.storage.delete([drop]).catch((err: unknown) => {
        this.logger.warn({ err, key: drop.key }, "Couldn't delete a replaced video file");
      });
      this.logger.log(
        { asset: v.id, before: v.size_bytes, after: small.length },
        "Video compressed",
      );
    } catch (err) {
      this.logger.warn({ err, asset: v.id }, "Video compression failed; the upload is kept");
      await this.prisma.mediaAsset.update({
        where: { id: v.id },
        data: { compress_failed_at: new Date() },
      });
    }
  }
}
