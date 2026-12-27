import { Module } from "@nestjs/common";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { PopupsController } from "./popups.controller";
import { PopupsDashboardService } from "./popups-dashboard.service";
import { PopupsDataModule } from "./popups-data.module";
import { PopupsStorefrontController } from "./popups-storefront.controller";
import { PopupsStorefrontService } from "./popups-storefront.service";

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
