import { Module } from "@nestjs/common";
import { InventoryController } from "./inventory.controller";
import { InventoryService } from "./inventory.service";
import { LocationsController } from "./locations.controller";
import { LocationsService } from "./locations.service";
import { StockAlertsService } from "./stock-alerts.service";

@Module({
  controllers: [InventoryController, LocationsController],
  providers: [InventoryService, StockAlertsService, LocationsService],
  exports: [InventoryService, StockAlertsService],
})
export class InventoryModule {}
