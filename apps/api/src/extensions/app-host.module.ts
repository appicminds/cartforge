import { Global, Module } from "@nestjs/common";
import {
  CUSTOMER_SESSIONS,
  STOCK_ALERTS,
  STOREFRONT_CATALOG,
  STOREFRONT_LINKS,
  STOREFRONT_STORES,
} from "@cartforge/server-kit/host";
import { CommerceModule } from "../commerce/commerce.module";
import { CustomerAccountsService } from "../commerce/customers/customer-accounts.service";
import { InventoryModule } from "../inventory/inventory.module";
import { StockAlertsService } from "../inventory/stock-alerts.service";
import { DomainsService } from "../platform/domains.service";
import { StorefrontService } from "../storefront/storefront.service";

/**
 * The main-system services the store apps (store-apps/*) use, under the tokens in
 * `@cartforge/server-kit/host`, so an app's package never imports the API itself.
 * Each token is the existing service: same instance, same behaviour.
 */
@Global()
@Module({
  imports: [CommerceModule, InventoryModule],
  providers: [
    { provide: STOREFRONT_STORES, useExisting: StorefrontService },
    { provide: STOREFRONT_LINKS, useExisting: DomainsService },
    { provide: CUSTOMER_SESSIONS, useExisting: CustomerAccountsService },
    { provide: STOREFRONT_CATALOG, useExisting: StorefrontService },
    { provide: STOCK_ALERTS, useExisting: StockAlertsService },
  ],
  exports: [
    STOREFRONT_STORES,
    STOREFRONT_LINKS,
    CUSTOMER_SESSIONS,
    STOREFRONT_CATALOG,
    STOCK_ALERTS,
  ],
})
export class AppHostModule {}
