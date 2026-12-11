import { Module, type OnModuleInit } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ExtensionsService } from "../extensions/extensions.service";
import { MediaModule } from "../media/media.module";
import {
  ReviewPhotosInterceptor,
  ReviewRequestsController,
  ReviewRequestsCronController,
} from "./review-requests.controller";
import { ReviewRequestsService } from "./review-requests.service";
import { ReviewsStorefrontController } from "./reviews-storefront.controller";
import { ReviewsStorefrontService } from "./reviews-storefront.service";
import { ReviewsController } from "./reviews.controller";
import { ReviewsService } from "./reviews.service";

/** The Reviews app (docs/APPS.md §3). */
@Module({
  imports: [AuthModule, MediaModule],
  controllers: [
    ReviewsController,
    ReviewsStorefrontController,
    ReviewRequestsController,
    ReviewRequestsCronController,
  ],
  providers: [
    ReviewsService,
    ReviewsStorefrontService,
    ReviewRequestsService,
    ReviewPhotosInterceptor,
  ],
  exports: [ReviewsService, ReviewRequestsService],
})
export class ReviewsModule implements OnModuleInit {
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
