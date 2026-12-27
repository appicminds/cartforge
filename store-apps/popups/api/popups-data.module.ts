import { Module, type OnModuleInit } from "@nestjs/common";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { PopupsService } from "./popups.service";

/**
 * Popups' data, without its routes: the service and its purger. The main API loads only this
 * when Popups runs in its own container (EXTERNAL_APPS=popups), so the daily clean-up of
 * uninstalled apps (which runs in the main API) still deletes Popups' data.
 *
 * Its own file on purpose: scripts/images-to-build.sh rebuilds the main image when this file,
 * or anything it imports, changes.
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
