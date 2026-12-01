import { Module } from "@nestjs/common";
import { InventoryController } from "./inventory.controller";
import { InventoryService } from "./inventory.service";
import { LocationsController } from "./locations.controller";
import { LocationsService } from "./locations.service";
import { TransfersService } from "./transfers.service";

@Module({
  controllers: [InventoryController, LocationsController],
  providers: [InventoryService, LocationsService, TransfersService],
  exports: [InventoryService, LocationsService],
})
export class InventoryModule {}
