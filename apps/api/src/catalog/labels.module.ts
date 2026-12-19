import { Global, Module } from "@nestjs/common";
import { LabelsController } from "./labels.controller";
import { LabelsService } from "./labels.service";
import { TaxonomyController } from "./taxonomy.controller";

/** Product labels; global so the storefront can show them. */
@Global()
@Module({
  controllers: [LabelsController, TaxonomyController],
  providers: [LabelsService],
  exports: [LabelsService],
})
export class LabelsModule {}
