export { WishlistDataModule } from "./wishlist-data.module";
export { WishlistModule } from "./wishlist.module";
export { WishlistService } from "./wishlist.service";
export { WishlistEmailsService } from "./wishlist-emails.service";
// Used by the main system's stock alerts (apps/api/src/inventory/stock-alerts.service.ts).
export { backInStockEmail } from "./wishlist-emails";
export { variantLabel, variantStock } from "./wishlist-stock";
