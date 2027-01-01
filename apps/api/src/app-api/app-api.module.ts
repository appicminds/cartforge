import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AppApiController } from "./app-api.controller";
import { AppApiGuard } from "./app-api.guard";
import { AppApiService } from "./app-api.service";
import { AppTokensService } from "./app-tokens.service";

/** The app contract's API (docs/APPS.md §9): app tokens and what apps may read through them. */
@Module({
  imports: [AuthModule],
  controllers: [AppApiController],
  providers: [AppTokensService, AppApiService, AppApiGuard],
  exports: [AppTokensService],
})
export class AppApiModule {}
