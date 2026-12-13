import type { Prisma } from "@cartforge/database";
import { AppException } from "../common/app-exception";
import type { PrismaService } from "../prisma/prisma.service";

/** How long an uploaded video waits for its review (the daily sweep removes it after). */
const UNUSED_MS = 86_400_000;

/**
 * The review's video: a live video of this store, uploaded in the last day or already on
 * this review, and not on another review. Its id, or a field error.
 */
export async function reviewVideoId(
  db: Prisma.TransactionClient | PrismaService,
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
  const others = a.review_media.filter((m) => m.review_id !== reviewId);
  if (others.length) throw bad();
  const onThis = a.review_media.length > others.length;
  if (!onThis && Date.now() - a.created_at.getTime() > UNUSED_MS) throw bad();
  return a.id;
}
