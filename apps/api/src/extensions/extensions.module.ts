import { Global, Module } from "@nestjs/common";
import { ExtensionsController, ExtensionsCronController } from "./extensions.controller";
import { ExtensionsService } from "./extensions.service";
import { AppInstalledGuard } from "./requires-app";

/** Apps (docs/APPS.md). Global so each app's module and the storefront can check installs. */
@Global()
@Module({
  controllers: [ExtensionsController, ExtensionsCronController],
  providers: [ExtensionsService, AppInstalledGuard],
  exports: [ExtensionsService, AppInstalledGuard],
})
export class ExtensionsModule {}
