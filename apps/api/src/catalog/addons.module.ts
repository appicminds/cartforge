import { Global, Module } from "@nestjs/common";
import { AddonsController } from "./addons.controller";
import { AddonsService } from "./addons.service";

/** Product add-ons; global so the storefront and cart can price them. */
@Global()
@Module({
  controllers: [AddonsController],
  providers: [AddonsService],
  exports: [AddonsService],
})
export class AddonsModule {}
