import { Module, type OnModuleInit } from "@nestjs/common";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { WishlistCronController } from "./wishlist-cron.controller";
import { WishlistEmailsService } from "./wishlist-emails.service";
import { WishlistService } from "./wishlist.service";

/**
 * Wishlist's data and timed jobs, without its routes: the services, the purger and the
 * scheduler's endpoint (`/internal/cron/wishlist`, which belongs to the main system's
 * scheduler). The main API loads only this when Wishlist runs in its own container
 * (EXTERNAL_APPS=wishlist), so the daily clean-up and the emails still run, once, there.
 *
 * Its own file on purpose: scripts/images-to-build.sh rebuilds the main image when this file,
 * or anything it imports, changes.
 */
@Module({
  controllers: [WishlistCronController],
  providers: [WishlistService, WishlistEmailsService],
  exports: [WishlistService, WishlistEmailsService],
})
export class WishlistDataModule implements OnModuleInit {
  constructor(
    private readonly extensions: ExtensionsService,
    private readonly wishlist: WishlistService,
  ) {}

  /** 30 days after uninstall, the store's wishlists and the app's email log are deleted. */
  onModuleInit(): void {
    this.extensions.registerPurger("wishlist", (tx, storeId) =>
      this.wishlist.purgeStore(tx, storeId),
    );
  }
}
