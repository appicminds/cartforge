import { Module, type OnModuleInit } from "@nestjs/common";
import { ExtensionsService } from "../extensions/extensions.service";
import { ReviewsController } from "./reviews.controller";
import { ReviewsService } from "./reviews.service";

/** The Reviews app (docs/APPS.md §3). */
@Module({
  controllers: [ReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule implements OnModuleInit {
  constructor(
    private readonly extensions: ExtensionsService,
    private readonly reviews: ReviewsService,
  ) {}

  /** 30 days after uninstall, the store's reviews are deleted with the app. */
  onModuleInit(): void {
    this.extensions.registerPurger("reviews", (tx, storeId) =>
      this.reviews.purgeStore(tx, storeId),
    );
  }
}
