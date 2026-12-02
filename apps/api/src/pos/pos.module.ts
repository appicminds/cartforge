import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CommerceModule } from "../commerce/commerce.module";
import { InventoryModule } from "../inventory/inventory.module";
import { NotifyModule } from "../notify/notify.module";
import { PosDeviceGuard } from "./device.guard";
import { PosAdminService } from "./pos-admin.service";
import { PosCustomersService } from "./pos-customers.service";
import { PosAdminController, PosDeviceController, PosReportsController } from "./pos.controller";
import { PosReportsService } from "./pos-reports.service";
import { PosDeviceService } from "./pos-device.service";
import { PosSyncService } from "./pos-sync.service";

/** Point of Sale (docs/POS.md). */
@Module({
  imports: [AuthModule, CommerceModule, InventoryModule, NotifyModule],
  controllers: [PosAdminController, PosReportsController, PosDeviceController],
  providers: [
    PosAdminService,
    PosDeviceService,
    PosSyncService,
    PosCustomersService,
    PosReportsService,
    PosDeviceGuard,
  ],
})
export class PosModule {}
