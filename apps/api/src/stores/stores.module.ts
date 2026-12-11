import { Module } from "@nestjs/common";
import { PlatformModule } from "../platform/platform.module";
import { StoreAccessModule } from "../storefront/store-access.module";
import { StoresController } from "./stores.controller";

@Module({ imports: [PlatformModule, StoreAccessModule], controllers: [StoresController] })
export class StoresModule {}
