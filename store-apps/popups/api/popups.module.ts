import { Module, type OnModuleInit } from "@nestjs/common";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { PopupsController } from "./popups.controller";
import { PopupsDashboardService } from "./popups-dashboard.service";
import { PopupsService } from "./popups.service";
import { PopupsStorefrontController } from "./popups-storefront.controller";
import { PopupsStorefrontService } from "./popups-storefront.service";

/**
 * The Popups app (docs/APPS.md §7). Main-system services come from the host: the
 * global modules (database, Redis, mail, app installs) and the tokens in
 * `@cartforge/server-kit/host`, which the API provides.
 */
@Module({
  controllers: [PopupsController, PopupsStorefrontController],
  // RateLimitService keeps no state of its own (the counters are in Redis).
  providers: [PopupsService, PopupsDashboardService, PopupsStorefrontService, RateLimitService],
  exports: [PopupsService],
})
export class PopupsModule implements OnModuleInit {
  constructor(
    private readonly extensions: ExtensionsService,
    private readonly popups: PopupsService,
  ) {}

  /** 30 days after uninstall, the store's forms and their stats are deleted. */
  onModuleInit(): void {
    this.extensions.registerPurger("popups", (tx, storeId) => this.popups.purgeStore(tx, storeId));
  }
}
