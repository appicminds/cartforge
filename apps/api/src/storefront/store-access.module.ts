import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { StoreAccessController } from "./store-access.controller";
import { StoreAccessService } from "./store-access.service";

/** Coming-soon mode: the shopper-facing endpoints and the pass checks the admin shares. */
@Module({
  imports: [AuthModule],
  controllers: [StoreAccessController],
  providers: [StoreAccessService],
  exports: [StoreAccessService],
})
export class StoreAccessModule {}
