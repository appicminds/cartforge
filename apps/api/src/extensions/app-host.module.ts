import { Global, Module } from "@nestjs/common";
import {
  APP_IMPORTS,
  CUSTOMER_SESSIONS,
  MEDIA_UPLOADS,
  STOCK_ALERTS,
  STOREFRONT_CATALOG,
  STOREFRONT_LINKS,
  STOREFRONT_STORES,
} from "@cartforge/server-kit/host";
import { CommerceModule } from "../commerce/commerce.module";
import { CustomerAccountsService } from "../commerce/customers/customer-accounts.service";
import { ImportsModule } from "../imports/imports.module";
import { ImportsService } from "../imports/imports.service";
import { InventoryModule } from "../inventory/inventory.module";
import { StockAlertsService } from "../inventory/stock-alerts.service";
import { MediaModule } from "../media/media.module";
import { MediaService } from "../media/media.service";
import { DomainsService } from "../platform/domains.service";
import { StorefrontService } from "../storefront/storefront.service";

/**
 * The main-system services the store apps (store-apps/*) use, under the tokens in
 * `@cartforge/server-kit/host`, so an app's package never imports the API itself.
 * Each token is the existing service: same instance, same behaviour.
 */
@Global()
@Module({
  imports: [CommerceModule, InventoryModule, MediaModule, ImportsModule],
  providers: [
    { provide: STOREFRONT_STORES, useExisting: StorefrontService },
    { provide: STOREFRONT_LINKS, useExisting: DomainsService },
    { provide: CUSTOMER_SESSIONS, useExisting: CustomerAccountsService },
    { provide: STOREFRONT_CATALOG, useExisting: StorefrontService },
    { provide: STOCK_ALERTS, useExisting: StockAlertsService },
    { provide: MEDIA_UPLOADS, useExisting: MediaService },
    { provide: APP_IMPORTS, useExisting: ImportsService },
  ],
  exports: [
    STOREFRONT_STORES,
    STOREFRONT_LINKS,
    CUSTOMER_SESSIONS,
    STOREFRONT_CATALOG,
    STOCK_ALERTS,
    MEDIA_UPLOADS,
    APP_IMPORTS,
  ],
})
export class AppHostModule {}
