import type { Prisma } from "@cartforge/database";
import { AppException } from "@cartforge/server-kit/errors";
import type { PrismaService } from "@cartforge/server-kit/prisma";
import type { RedisService } from "@cartforge/server-kit/redis";

/** How long an uploaded video waits for its review (the daily sweep removes it after). */
const UNUSED_MS = 86_400_000;

/**
 * Set for a day when a shopper finishes an upload. The media library keeps one copy of
 * identical files, so uploading a video that is already stored (the same clip twice, or
 * a retry) gives the existing one, which may be older or on another review. Having just
 * uploaded the file shows the shopper has it, so that video may be used again, once.
 */
export const reviewVideoUploadKey = (storeId: string, assetId: string) =>
  `review-video-upload:${storeId}:${assetId}`;

/**
 * The review's video: a live video of this store that the shopper uploaded in the last
 * day, or one already on this review, and otherwise new and not on another review. Its
 * id, or a field error.
 */
export async function reviewVideoId(
  db: Prisma.TransactionClient | PrismaService,
  redis: Pick<RedisService, "getdel">,
  storeId: string,
  videoId: string,
  reviewId: string | null,
): Promise<string> {
  const bad = () =>
    AppException.validation([
      { path: "video_id", message: "Upload the video again", code: "invalid" },
    ]);
  const a = await db.mediaAsset.findFirst({
    where: {
      id: videoId,
      store_id: storeId,
      deleted_at: null,
      mime_type: { startsWith: "video/" },
    },
    select: { id: true, created_at: true, review_media: { select: { review_id: true } } },
  });
  if (!a) throw bad();
  // Used once: the upload is for this review.
  if (await redis.getdel(reviewVideoUploadKey(storeId, a.id))) return a.id;
  const others = a.review_media.filter((m) => m.review_id !== reviewId);
  if (others.length) throw bad();
  const onThis = a.review_media.length > others.length;
  if (!onThis && Date.now() - a.created_at.getTime() > UNUSED_MS) throw bad();
  return a.id;
}
