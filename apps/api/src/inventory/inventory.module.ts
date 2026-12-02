import { Module } from "@nestjs/common";
import { InventoryController } from "./inventory.controller";
import { InventoryService } from "./inventory.service";
import { StockAlertsService } from "./stock-alerts.service";

@Module({
  controllers: [InventoryController],
  providers: [InventoryService, StockAlertsService],
  exports: [InventoryService, StockAlertsService],
})
export class InventoryModule {}
