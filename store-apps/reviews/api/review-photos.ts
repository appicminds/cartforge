import { MEDIA_UPLOADS, type MediaUploads, type UploadedFile } from "@cartforge/server-kit/host";
import type { Prisma } from "@cartforge/database";
import { REVIEW_MAX_PHOTOS } from "@cartforge/types";
import { AppException } from "@cartforge/server-kit/errors";

/**
 * Puts a shopper's photos through the media pipeline (checked, resized, stored, kept
 * out of the store's library) and returns the review's photo ids: `kept` first.
 */
export async function uploadReviewPhotos(
  media: MediaUploads,
  storeId: string,
  files: UploadedFile[],
  kept: string[] = [],
): Promise<string[]> {
  if (kept.length + files.length > REVIEW_MAX_PHOTOS)
    throw AppException.validation([
      { path: "photos", message: `Add up to ${REVIEW_MAX_PHOTOS} photos`, code: "too_many" },
    ]);
  const ids = [...kept];
  for (const f of files) {
    const a = await media.upload(f, null, { store_id: storeId, user_id: null }, "review");
    if (!ids.includes(a.id)) ids.push(a.id);
  }
  return ids.slice(0, REVIEW_MAX_PHOTOS);
}

/** Replaces a review's photos (and the references that keep them from being deleted). */
export async function setReviewPhotos(
  tx: Prisma.TransactionClient,
  storeId: string,
  reviewId: string,
  ids: string[],
): Promise<void> {
  await tx.reviewMedia.deleteMany({ where: { review_id: reviewId } });
  await tx.mediaReference.deleteMany({
    where: { store_id: storeId, resource_type: "review", resource_id: reviewId },
  });
  if (!ids.length) return;
  await tx.reviewMedia.createMany({
    data: ids.map((media_asset_id, position) => ({
      store_id: storeId,
      review_id: reviewId,
      media_asset_id,
      position,
    })),
  });
  await tx.mediaReference.createMany({
    data: ids.map((media_asset_id) => ({
      store_id: storeId,
      media_asset_id,
      resource_type: "review",
      resource_id: reviewId,
    })),
    skipDuplicates: true,
  });
}
