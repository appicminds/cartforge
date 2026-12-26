import { Module } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import { AuditModule } from "./audit/audit.service";
import { AuthModule } from "./auth/auth.module";
import { HttpExceptionFilter } from "./common/http-exception.filter";
import { loggerParams } from "./common/logger";
import { ConfigModule } from "./config/config.module";
import { API_ENV, type ApiEnv } from "./config/env";
import { HealthModule } from "./health/health.controller";
import { PrismaModule } from "./prisma/prisma.service";
import { CatalogModule } from "./catalog/catalog.module";
import { AddonsModule } from "./catalog/addons.module";
import { LabelsModule } from "./catalog/labels.module";
import { ImportsModule } from "./imports/imports.module";
import { CommerceModule } from "./commerce/commerce.module";
import { MarketsModule } from "./commerce/markets/markets.module";
import { SalesModule } from "./commerce/sales/sales.module";
import { OnlineStoreModule } from "./online-store/online-store.module";
import { PlatformModule } from "./platform/platform.module";
import { OutboxModule } from "./common/outbox.service";
import { InventoryModule } from "./inventory/inventory.module";
import { OrdersModule } from "./orders/order-snapshot.service";
import { MediaModule } from "./media/media.module";
import { MailModule } from "./mail/mail.module";
import { StaffModule } from "./staff/staff.module";
import { ProductsModule } from "./products/products.module";
import { StorageModule } from "./storage/storage.module";
import { StoreAccessModule } from "./storefront/store-access.module";
import { StorefrontModule } from "./storefront/storefront.module";
import { RedisModule } from "./redis/redis.service";
import { StoresModule } from "./stores/stores.module";
import { ExtensionsModule } from "./extensions/extensions.module";
import { AppHostModule } from "./extensions/app-host.module";
import { PopupsModule } from "@shopsyard-app/popups/api";
import { WishlistModule } from "./wishlist/wishlist.module";
import { ReviewsModule } from "./reviews/reviews.module";

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => loggerParams(env),
    }),
    PrismaModule,
    RedisModule,
    AuditModule,
    PlatformModule,
    AuthModule,
    HealthModule,
    StoresModule,
    StorageModule,
    MailModule,
    MediaModule,
    InventoryModule,
    OutboxModule,
    CatalogModule,
    AddonsModule,
    LabelsModule,
    ImportsModule,
    StorefrontModule,
    StoreAccessModule,
    OrdersModule,
    ProductsModule,
    StaffModule,
    MarketsModule,
    SalesModule,
    OnlineStoreModule,
    CommerceModule,
    ExtensionsModule,
    AppHostModule,
    ReviewsModule,
    PopupsModule,
    WishlistModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: HttpExceptionFilter }],
})
export class AppModule {}
