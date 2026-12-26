import { Module, type OnModuleInit } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CommerceModule } from "../commerce/commerce.module";
import { ExtensionsService } from "../extensions/extensions.service";
import { InventoryModule } from "../inventory/inventory.module";
import { StorefrontModule } from "../storefront/storefront.module";
import { WishlistController } from "./wishlist.controller";
import { WishlistCronController } from "./wishlist-cron.controller";
import { WishlistEmailEditorService } from "./wishlist-email-editor.service";
import { WishlistEmailsService } from "./wishlist-emails.service";
import { WishlistDashboardService } from "./wishlist-dashboard.service";
import { WishlistService } from "./wishlist.service";
import { WishlistStorefrontController } from "./wishlist-storefront.controller";
import { WishlistStorefrontService } from "./wishlist-storefront.service";

/** The Wishlist and Back in stock app (docs/APPS.md §8). */
@Module({
  imports: [AuthModule, CommerceModule, InventoryModule, StorefrontModule],
  controllers: [WishlistController, WishlistStorefrontController, WishlistCronController],
  providers: [
    WishlistService,
    WishlistDashboardService,
    WishlistStorefrontService,
    WishlistEmailsService,
    WishlistEmailEditorService,
  ],
  exports: [WishlistService, WishlistEmailsService],
})
export class WishlistModule implements OnModuleInit {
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
