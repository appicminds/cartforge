import { NextResponse, type NextRequest } from "next/server";
import { storefront } from "@/lib/api";
import { discountPercent, priceView } from "@/lib/money";

export interface SearchSuggestion {
  handle: string;
  title: string;
  image: string | null;
  price: string | null;
  compare_at: string | null;
  discount: number | null;
  available: boolean;
}

/** Suggestions for the header's search box, as the shopper types. */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return NextResponse.json({ q, total: 0, products: [] });
  try {
    const [store, result] = await Promise.all([
      storefront.store(),
      storefront.products({ q, page_size: 6 }),
    ]);
    const products: SearchSuggestion[] = result.data.map((p) => {
      const view = priceView(p, p.currency, store.locale);
      const img = p.images[0];
      return {
        handle: p.handle,
        title: p.title,
        image: img ? (img.thumb_url ?? img.medium_url ?? img.url) : null,
        price: view?.label ?? null,
        compare_at: view?.compareAt ?? null,
        discount: discountPercent(p),
        available: p.available,
      };
    });
    return NextResponse.json(
      { q, total: result.meta.total, products },
      { headers: { "Cache-Control": "private, max-age=30" } },
    );
  } catch {
    return NextResponse.json({ q, total: 0, products: [], error: true }, { status: 502 });
  }
}
