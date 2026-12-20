import { Global, Module } from "@nestjs/common";
import { ColorsController } from "./colors.controller";
import { ColorsService } from "./colors.service";
import { LabelsController } from "./labels.controller";
import { LabelsService } from "./labels.service";
import { TaxonomyController } from "./taxonomy.controller";

/** Product labels (global so the storefront can show them), the taxonomy and the colour library. */
@Global()
@Module({
  controllers: [LabelsController, TaxonomyController, ColorsController],
  providers: [LabelsService, ColorsService],
  exports: [LabelsService],
})
export class LabelsModule {}
