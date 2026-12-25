import { Module, type OnModuleInit } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CommerceModule } from "../commerce/commerce.module";
import { ExtensionsService } from "../extensions/extensions.service";
import { PopupsController } from "./popups.controller";
import { PopupsDashboardService } from "./popups-dashboard.service";
import { PopupsService } from "./popups.service";
import { PopupsStorefrontController } from "./popups-storefront.controller";
import { PopupsStorefrontService } from "./popups-storefront.service";

/** The Popups app (docs/APPS.md §7). */
@Module({
  imports: [AuthModule, CommerceModule],
  controllers: [PopupsController, PopupsStorefrontController],
  providers: [PopupsService, PopupsDashboardService, PopupsStorefrontService],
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
