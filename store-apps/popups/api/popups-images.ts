import type { PrismaService } from "@cartforge/server-kit/prisma";
import { mediaUrls } from "@cartforge/server-kit/media-mapper";

/**
 * Image addresses for a store's forms: each media id asked for, plus "default", the photo
 * of the store's first active product, used by image layouts that have no photo chosen.
 */
export async function formImages(
  prisma: PrismaService,
  storeId: string,
  ids: Iterable<string>,
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids)];
  const [assets, first] = await Promise.all([
    wanted.length
      ? prisma.mediaAsset.findMany({
          where: { id: { in: wanted }, store_id: storeId },
          include: { derivatives: true },
        })
      : Promise.resolve([]),
    prisma.productMedia.findFirst({
      where: { product: { store_id: storeId, status: "active", deleted_at: null } },
      orderBy: [{ product: { created_at: "asc" } }, { position: "asc" }],
      include: { asset: { include: { derivatives: true } } },
    }),
  ]);
  const best = (a: Parameters<typeof mediaUrls>[0]) => {
    const u = mediaUrls(a);
    return u.large_url ?? u.url;
  };
  const out = new Map(assets.map((a) => [a.id, best(a)]));
  if (first) out.set("default", best(first.asset));
  return out;
}
