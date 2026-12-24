import { Module, type OnModuleInit } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ExtensionsService } from "../extensions/extensions.service";
import { CommerceModule } from "../commerce/commerce.module";
import { ImportsModule } from "../imports/imports.module";
import { MediaModule } from "../media/media.module";
import {
  ReviewPhotosInterceptor,
  ReviewRequestsController,
  ReviewRequestsCronController,
} from "./review-requests.controller";
import { ReviewFormService } from "./review-form.service";
import { ReviewImportsService } from "./review-imports.service";
import { ReviewPrivateReplyService } from "./review-private-reply.service";
import { ReviewRequestsService } from "./review-requests.service";
import { ReviewVideosService } from "./review-videos.service";
import { ReviewEmailEventsService } from "./review-email-events.service";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewEmailEditorService } from "./review-email-editor.service";
import { ReviewRewardsService } from "./review-rewards.service";
import { ReviewWidgetsService } from "./review-widgets.service";
import { ReviewAttributesService } from "./review-attributes.service";
import { QuestionsController, QuestionsStorefrontController } from "./questions.controller";
import { QuestionsService } from "./questions.service";
import {
  ReviewGoogleFeedController,
  ReviewGoogleFeedStorefrontController,
} from "./review-google-feed.controller";
import { ReviewGoogleFeedService } from "./review-google-feed.service";
import {
  ReviewHighlightsController,
  ReviewHighlightsStorefrontController,
} from "./review-highlights.controller";
import { ReviewHighlightsService } from "./review-highlights.service";
import { ReviewsStorefrontController } from "./reviews-storefront.controller";
import { ReviewsStorefrontService } from "./reviews-storefront.service";
import { ReviewsController } from "./reviews.controller";
import { ReviewsDashboardService } from "./reviews-dashboard.service";
import { ReviewsService } from "./reviews.service";

/** The Reviews app (docs/APPS.md §3). */
@Module({
  imports: [AuthModule, MediaModule, CommerceModule, ImportsModule],
  controllers: [
    // Before ReviewsController, whose GET /reviews/:id would otherwise take /reviews/questions
    // and /reviews/google-feed.
    QuestionsController,
    QuestionsStorefrontController,
    ReviewGoogleFeedController,
    ReviewGoogleFeedStorefrontController,
    ReviewHighlightsController,
    ReviewHighlightsStorefrontController,
    ReviewsController,
    ReviewsStorefrontController,
    ReviewRequestsController,
    ReviewRequestsCronController,
  ],
  providers: [
    ReviewsService,
    ReviewsDashboardService,
    ReviewsStorefrontService,
    ReviewRequestsService,
    ReviewPrivateReplyService,
    ReviewVideosService,
    ReviewEmailEventsService,
    ReviewNotificationsService,
    ReviewEmailEditorService,
    ReviewWidgetsService,
    ReviewAttributesService,
    QuestionsService,
    ReviewGoogleFeedService,
    ReviewHighlightsService,
    ReviewFormService,
    ReviewRewardsService,
    ReviewImportsService,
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
