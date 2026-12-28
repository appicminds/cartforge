import { Module } from "@nestjs/common";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { ReviewPhotosInterceptor, ReviewRequestsController } from "./review-requests.controller";
import { ReviewFormService } from "./review-form.service";
import { ReviewPrivateReplyService } from "./review-private-reply.service";
import { ReviewVideosService } from "./review-videos.service";
import { ReviewEmailEventsService } from "./review-email-events.service";
import { ReviewEmailEditorService } from "./review-email-editor.service";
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
import { ReviewsDataModule } from "./reviews-data.module";
import { ReviewsDashboardService } from "./reviews-dashboard.service";

/** The Reviews app (docs/APPS.md §3). */
@Module({
  imports: [ReviewsDataModule],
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
  ],
  providers: [
    // RateLimitService keeps no state of its own (the counters are in Redis).
    RateLimitService,
    ReviewsDashboardService,
    ReviewsStorefrontService,
    ReviewPrivateReplyService,
    ReviewVideosService,
    ReviewEmailEventsService,
    ReviewEmailEditorService,
    ReviewWidgetsService,
    ReviewAttributesService,
    QuestionsService,
    ReviewGoogleFeedService,
    ReviewHighlightsService,
    ReviewFormService,
    ReviewPhotosInterceptor,
  ],
  exports: [ReviewsDataModule],
})
export class ReviewsModule {}
