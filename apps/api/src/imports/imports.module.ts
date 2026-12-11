import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { InventoryModule } from "../inventory/inventory.module";
import { MediaModule } from "../media/media.module";
import { ProductsModule } from "../products/products.module";
import { ExportsService } from "./exports.service";
import { ImportsController } from "./imports.controller";
import { ImportsService } from "./imports.service";

/** CSV import and export for products, customers, inventory and orders. */
@Module({
  imports: [CatalogModule, InventoryModule, MediaModule, ProductsModule],
  controllers: [ImportsController],
  providers: [ImportsService, ExportsService],
  exports: [ImportsService],
})
export class ImportsModule {}
