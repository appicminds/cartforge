import { Module } from "@nestjs/common";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { WishlistController } from "./wishlist.controller";
import { WishlistDataModule } from "./wishlist-data.module";
import { WishlistEmailEditorService } from "./wishlist-email-editor.service";
import { WishlistDashboardService } from "./wishlist-dashboard.service";
import { WishlistStorefrontController } from "./wishlist-storefront.controller";
import { WishlistStorefrontService } from "./wishlist-storefront.service";

/**
 * The Wishlist & Notify me app (docs/APPS.md §8). Main-system services come from the host:
 * the global modules (database, Redis, mail, app installs) and the tokens in
 * `@cartforge/server-kit/host` (stores, links, catalog, shopper sessions, stock alerts),
 * which the API provides.
 *
 * Its routes are those of the controllers listed here (the API reads them from this list to
 * forward them when Wishlist runs apart), so every Wishlist controller with its own prefix
 * belongs in it. The scheduler's endpoint is in WishlistDataModule.
 */
@Module({
  imports: [WishlistDataModule],
  controllers: [WishlistController, WishlistStorefrontController],
  providers: [
    // RateLimitService keeps no state of its own (the counters are in Redis).
    RateLimitService,
    WishlistDashboardService,
    WishlistStorefrontService,
    WishlistEmailEditorService,
  ],
  exports: [WishlistDataModule],
})
export class WishlistModule {}
