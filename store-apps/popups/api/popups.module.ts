import { Module, type OnModuleInit } from "@nestjs/common";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { PopupsController } from "./popups.controller";
import { PopupsDashboardService } from "./popups-dashboard.service";
import { PopupsService } from "./popups.service";
import { PopupsStorefrontController } from "./popups-storefront.controller";
import { PopupsStorefrontService } from "./popups-storefront.service";

/**
 * Popups' data, without its routes: the service and its purger. The main API loads only this
 * when Popups runs in its own container (EXTERNAL_APPS=popups), so the daily clean-up of
 * uninstalled apps (which runs in the main API) still deletes Popups' data.
 */
@Module({
  providers: [PopupsService],
  exports: [PopupsService],
})
export class PopupsDataModule implements OnModuleInit {
  constructor(
    private readonly extensions: ExtensionsService,
    private readonly popups: PopupsService,
  ) {}

  /** 30 days after uninstall, the store's forms and their stats are deleted. */
  onModuleInit(): void {
    this.extensions.registerPurger("popups", (tx, storeId) => this.popups.purgeStore(tx, storeId));
  }
}

/**
 * The Popups app (docs/APPS.md §7). Main-system services come from the host: the
 * global modules (database, Redis, mail, app installs) and the tokens in
 * `@cartforge/server-kit/host`, which the API provides.
 *
 * Its routes are those of the controllers listed here (the API reads them from this list to
 * forward them when Popups runs apart), so every Popups controller belongs in it.
 */
@Module({
  imports: [PopupsDataModule],
  controllers: [PopupsController, PopupsStorefrontController],
  // RateLimitService keeps no state of its own (the counters are in Redis).
  providers: [PopupsDashboardService, PopupsStorefrontService, RateLimitService],
  exports: [PopupsDataModule],
})
export class PopupsModule {}
