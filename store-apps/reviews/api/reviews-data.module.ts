import { Module, type OnModuleInit } from "@nestjs/common";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { ReviewImportsService } from "./review-imports.service";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewRequestsService } from "./review-requests.service";
import { ReviewRewardsService } from "./review-rewards.service";
import { ReviewsService } from "./reviews.service";
import { ReviewsCronController } from "./reviews-cron.controller";

/**
 * Reviews' data and timed jobs, without its routes. The main API loads only this when
 * Reviews runs in its own container (EXTERNAL_APPS=…,reviews), so these still run there,
 * once: the scheduler's endpoint (`/internal/cron/reviews`: review requests, reminders,
 * the weekly summary, the photo clean-up), the CSV import kind (imports run in the main
 * API), the theme blocks on first install and the clean-up 30 days after an uninstall.
 *
 * Its own file on purpose: scripts/images-to-build.sh rebuilds the main image when this file,
 * or anything it imports, changes.
 */
@Module({
  controllers: [ReviewsCronController],
  providers: [
    ReviewsService,
    ReviewRewardsService,
    ReviewNotificationsService,
    ReviewRequestsService,
    ReviewImportsService,
  ],
  exports: [
    ReviewsService,
    ReviewRewardsService,
    ReviewNotificationsService,
    ReviewRequestsService,
  ],
})
export class ReviewsDataModule implements OnModuleInit {
  constructor(
    private readonly extensions: ExtensionsService,
    private readonly reviews: ReviewsService,
  ) {}

  /**
   * First install: stars under the product title and a reviews section on product
   * pages, in every theme. 30 days after uninstall, the store's reviews are deleted.
   */
  onModuleInit(): void {
    this.extensions.registerFirstInstall("reviews", (tx, storeId) =>
      this.reviews.addToThemes(tx, storeId),
    );
    this.extensions.registerPurger("reviews", (tx, storeId) =>
      this.reviews.purgeStore(tx, storeId),
    );
  }
}
