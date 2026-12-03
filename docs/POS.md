# Point of Sale (POS)

ShopsYard POS lets a merchant sell in their physical shop from the same products, stock,
customers, discounts and orders as their online store. This document is the full plan; the
development phases and tasks are at the end and in [`TASKS.md`](./TASKS.md) (POS section).

## 1. Decisions (product owner, 2026-12-01)

| Topic        | Decision                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| Form factor  | Installable web app (PWA), new `apps/pos`. Runs on Android tablets/phones, iPads, Windows/Mac laptops. No app store |
| Offline      | Selling works with no internet **from the first release**                                                           |
| Payments (1) | Cash with change, card on the shop's own terminal (recorded with reference), JazzCash/Easypaisa/Raast QR, split     |
| Delivery     | Phased: a complete selling MVP first, then operations, reporting, hardware and integrated payments                  |
| Editions     | Same in SaaS and self-hosted; served by the existing server images                                                  |

## 2. How a merchant uses it

**Setup (once, in the admin):**

1. **Settings → Locations** — add the shop (e.g. "Gulberg shop"). Stock is tracked per location;
   transfer or receive stock into it.
2. **Point of Sale → Registers** — add a register ("Counter 1") at that location: receipt header and
   footer, which payment methods it takes, wallet/Raast details for the QR, cash float default.
3. **Point of Sale → Staff** — give staff a 4–6 digit POS PIN and a POS role (Cashier, Shop manager).
4. **Pair a device** — on the tablet open `pos.<platform domain>` (or `<store domain>/pos`), enter the
   one-time pairing code shown in the admin, then **Install** (Add to Home Screen). The register opens
   full-screen from then on and downloads the catalog for offline use.

**Every day, at the counter:**

1. Staff enters their PIN → **Open shift** and count the opening float.
2. Scan barcodes (USB/Bluetooth scanner or camera), search, or tap product tiles. Choose variants.
3. Optionally attach a customer by phone number, add a discount code or a manual discount
   (if allowed), add a note.
4. **Charge** → pick one or more tenders: cash (change due shown), card (amount + terminal
   reference/last 4), JazzCash/Easypaisa/Raast (QR with amount and receipt number; staff confirms
   receipt), split across any of these.
5. Receipt prints on the 80 mm printer (and later: WhatsApp/SMS/email). Next customer.
6. **Close shift**: count cash, see expected vs counted, print the Z report. Cash in/out (petty cash,
   bank drops) can be recorded during the shift.

**Returns/exchanges (phase 2):** scan the receipt barcode or search the order, choose items, restock
to this shop, refund by original tender or cash/store credit.

**Hardware** — nothing to install, no drivers in phase 1:

| Device           | Phase 1                                       | Later                               |
| ---------------- | --------------------------------------------- | ----------------------------------- |
| Barcode scanner  | Any USB/Bluetooth scanner in keyboard mode    | Camera scanning on phones           |
| Receipt printer  | 80 mm thermal printer via the browser's print | ESC/POS direct (WebUSB / Bluetooth) |
| Cash drawer      | Opened by hand or by the printer              | Kicked by ESC/POS after cash sales  |
| Card terminal    | The bank's standalone machine; POS records it | Integrated terminal (phase 4)       |
| Customer display | —                                             | Second screen / tablet (phase 4)    |

## 3. Architecture

```
apps/pos (Next.js PWA, static shell)          apps/api (NestJS)
 ├─ Service worker: app shell cache            ├─ pos/ module (new)
 ├─ IndexedDB: catalog, stock, staff,          │   ├─ devices: pair, revoke, heartbeat
 │   customers (recent), outbox, receipts      │   ├─ catalog: snapshot + delta (?since=)
 ├─ @cartforge/checkout-engine (on device)     │   ├─ sales: idempotent sync
 └─ Sync worker: pull catalog, push outbox  ⇄  │   ├─ shifts + cash movements
                                               │   └─ admin: registers, staff PINs, flags, reports
                                               ├─ inventory/ (applyInTx at register's location)
                                               └─ commerce/ (orders, payments, refunds, customers)
```

- **Same API, separate auth path.** A paired device holds a long-lived, revocable **device token**
  (stored hashed, like sessions). Staff act on that device by PIN; every sale records `staff_id`.
  The admin's cookie session is not used on registers.
- **Pricing on the device.** `packages/checkout-engine` is pure TypeScript (totals, tax, discounts,
  currency). The register uses it to price carts offline; the API re-runs the same engine on sync,
  so device and server agree. No new engine package.
- **One order per sale.** A POS sale becomes a normal `Order` with `source = "pos"`, so admin lists,
  customer history, analytics, refunds and exports already include it. Order number comes from the
  store sequence at sync; the receipt shows a per-register **receipt number** assigned offline
  (`C1-000123`), stored on the order.

## 4. Offline design

| Concern           | Approach                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App loads offline | Service worker precaches the app shell; register works from IndexedDB                                                                                                    |
| Catalog           | Full snapshot on pairing (active products, variants, barcodes, prices, images as small thumbs, tax settings, active discounts, register's stock); delta every 2–5 min    |
| Staff sign-in     | PIN hashes (Argon2id, high-cost) of staff allowed on this register cached on device; lockout after 5 wrong PINs                                                          |
| Making a sale     | Client UUID + receipt number; saved to the **outbox** in IndexedDB before printing; stock decremented locally                                                            |
| Sync              | Outbox pushed in order as soon as online (`POST /pos/sales`, idempotent on the client UUID, batched); retries with backoff; survives app restarts                        |
| Conflicts         | Server **accepts** a sale already handed to the customer even if stock goes negative, a price changed or a discount expired; records a **sync flag** for review in admin |
| Shifts / cash     | Shift open/close and cash in/out go through the same outbox                                                                                                              |
| Security          | Device token revocable in admin (device wipes local data on next contact); local data scoped to one store; outbox items signed with the device token on send             |
| Visibility        | Status bar: online/offline · N waiting to sync · last sync; warning after 24 h offline; admin shows each register's last contact and unsynced count                      |
| Not offline       | Customer search beyond cached recent customers; returns of orders not sold on this device; gift cards and integrated card payments (later phases)                        |

Multiple registers in one shop share the location's stock; each keeps its own local count and
re-syncs counts on every delta, so oversells between registers while offline are possible and are
surfaced as flags.

## 5. Data model (additions)

| Table / change       | Purpose                                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `pos_registers`      | store, location, name, code (`C1`), receipt header/footer, enabled tenders, wallet/Raast details, status                                |
| `pos_devices`        | register, token hash, label, user agent, paired_at, last_seen_at, revoked_at                                                            |
| `pos_pairing_codes`  | one-time 8-character codes, 10-minute expiry                                                                                            |
| `pos_staff`          | store membership → PIN hash, POS role, allowed registers, failed attempts                                                               |
| `pos_shifts`         | register, opened/closed by, opening float, expected/counted cash, difference, client UUID                                               |
| `pos_cash_movements` | shift, in/out, amount, reason, staff                                                                                                    |
| `pos_sync_flags`     | order/shift, kind (`negative_stock`, `price_changed`, `discount_invalid`, `total_mismatch`), resolved                                   |
| `orders` + columns   | `location_id`, `pos_register_id`, `pos_shift_id`, `staff_id`, `client_id` (unique per store), `receipt_number`, `sold_at` (device time) |
| `payments`           | one row per tender (split = several rows); providers `pos_cash`, `pos_card`, `pos_wallet`; `change_minor`                               |
| `stock_movements`    | existing `sale` / `returned` types at the register's location                                                                           |
| Permissions          | `pos.sell`, `pos.discount`, `pos.refund`, `pos.cash_drawer`, `pos.manage` (registers, staff, reports)                                   |

Existing: `inventory_locations`, `inventory_levels`, `product_variants.barcode` (indexed), customers,
discounts, refunds, idempotency keys.

## 6. API (under `/api/v1/pos`)

| Endpoint                                                                            | Auth                   | Notes                                               |
| ----------------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------- |
| `POST /pos/devices/pair`                                                            | pairing code           | returns device token, register config               |
| `GET /pos/bootstrap`                                                                | device                 | register, store settings, staff PIN hashes, tenders |
| `GET /pos/catalog?since=`                                                           | device                 | snapshot or delta (+ tombstones)                    |
| `GET /pos/stock?since=`                                                             | device                 | location stock levels                               |
| `POST /pos/sync`                                                                    | device                 | batch: sales, shifts, cash movements; idempotent    |
| `GET /pos/customers?q=` / `POST /pos/customers`                                     | device                 | online customer lookup/create                       |
| `GET /pos/orders/:receipt` (phase 2)                                                | device                 | for returns                                         |
| Admin: `/pos/registers`, `/pos/staff`, `/pos/devices`, `/pos/flags`, `/pos/reports` | session + `pos.manage` |                                                     |

## 7. Development phases

Each phase ends releasable; acceptance gates follow the PRD §27 style.

### POS-0 — Foundations ✅ (done 2026-12-01)

Locations become first-class in the admin, and the groundwork the register needs.

- Locations admin: create/rename/archive locations; stock per location on product and inventory pages;
  **stock transfer** between locations (two movements in one transaction).
- Permissions `pos.*` and POS roles (Cashier, Shop manager) in `packages/types`.
- Schema + migration for all POS tables and order columns (section 5).
- `apps/pos` scaffold (Next.js, PWA manifest, service worker, IndexedDB wrapper), wired into turbo,
  Docker images, Caddy (`pos.<platform domain>` and `/pos`), CI.
- **Gate:** merchant creates "Shop" location, transfers stock into it; `apps/pos` installs as a PWA
  and opens offline showing "Not paired".
- **As built:** Settings → Locations (shop/warehouse, code, address, archive only when empty,
  make default); Inventory → location selector, Transfer stock dialog, Transfers page; stock by
  location in the stock history. Transfers apply at once (one `transfer_out` + one `transfer_in`
  movement per item). Online orders still take stock from the default location. The POS tables
  exist but are unused until POS-1; the register shows "Not paired" with pairing switched off.

### POS-1 — Selling MVP, offline from day one ✅ (software done 2026-12-01)

- Admin: Point of Sale section — registers, pairing codes, devices (revoke), staff PINs.
- API: pairing, device token guard, bootstrap, catalog/stock snapshot + delta, batch sync with
  idempotency, server re-pricing via checkout-engine, stock at the register's location, sync flags.
- Register app:
  - PIN sign-in (offline), lock screen, switch staff.
  - Sell screen: scanner input, search, product grid by collection, variant picker, quantities,
    line and cart discounts (permission), discount codes from the cached set, notes.
  - Tender screen: cash with quick-amount buttons and change, card with reference, wallet/Raast QR,
    **split** tenders, remaining balance.
  - Receipt: 80 mm print layout with store logo, receipt number barcode, tax lines, tenders, change;
    reprint last receipt.
  - Shifts: open with float, cash in/out, close with count and Z report print.
  - Outbox + sync status bar; local stock decrement; delta refresh.
- Admin orders: "POS" source filter, register/staff/receipt number on the order page, sync-flag list.
- **Gate:** on an Android tablet with scanner and thermal printer, staff sells offline (cash, card,
  QR, split), goes back online, orders appear in admin with correct totals, tenders and stock at the
  shop location; a revoked device can no longer sync.
- **As built:**
  - Admin → Point of Sale: Registers (pair a device with a 15-minute one-time code, devices with
    online status, sign out a device, archive), Staff PINs (per register), Sync flags. Orders get a
    channel filter and a Point of Sale card (register, shop, cashier, receipt, tenders, change).
  - Register at `/pos`: pair, staff picker + PIN pad (checked offline, 5 tries then a 5-minute
    lock on that device), open shift with float, search/scan (Enter on an exact barcode or SKU adds
    it), product tiles with stock at the shop, quantities, manual line and sale discounts (with
    `pos.discount`), cash with quick notes and change, card with slip reference, wallet/Raast with
    the register's account details and transaction ID, split across any of them, 80 mm receipt
    (browser print) and reprint of the last one, cash in/out (with `pos.cash_drawer`), close shift
    with count and printable shift report.
  - Offline: sales, shifts and cash movements are written to the device's database before the
    receipt shows, then sent in order every 15 seconds and on reconnect; each is stored once on
    the server. The catalog refreshes by changes since the last download; stock shown keeps unsent
    sales subtracted.
  - Each device prints its own receipt numbers (`<register code>-<device>-000001`).
- **Moved to POS-2:** store discount codes and automatic discounts at the register (manual
  discounts only in POS-1); a variant picker and collection tabs (each variant is its own tile,
  found by search); store logo and a scannable receipt barcode on receipts. A wallet payment shows
  the account details to pay to, not a QR code: dynamic QR with automatic confirmation stays in
  POS-4 (a printed merchant QR from JazzCash/Easypaisa can sit at the till meanwhile).
- **Still to check by hand:** the gate on a real Android tablet with a USB scanner and an 80 mm
  thermal printer.

### POS-2 — Shop operations ✅ (done 2026-12-02)

- Store discount codes and automatic discounts at the register (same engine as checkout; usage
  limits counted at sync), variant picker and collection tabs, store logo and receipt barcode.
- Returns and exchanges: find by receipt barcode/number or customer; partial returns; restock to this
  location; refund to original tender, cash or store credit note; exchange = return + new sale.
- Customers at the counter: search/create by phone, attach to sale, purchase history, walk-in default.
- Held (parked) carts and resume; void a line/cart with reason (audit).
- Receipts by WhatsApp link / SMS / email; gift receipts without prices.
- Manager overrides: price override, discount above limit, no-sale drawer open — PIN of a manager.
- **Gate:** a returned item restocks the shop and refunds correctly in the shift's cash; manager
  override is recorded in the audit log.
- **Decisions (2026-12-01):** refunds go back in cash or by the original method (store credit waits
  for gift cards, POS-5); returns work online for any receipt and offline for the register's own
  sales; receipts by WhatsApp, email and SMS; customers can be phone-only.
- **As built:**
  - Customers: email is optional for customers added at a register; found by phone digits
    ("0300-1234567" = "03001234567"), email or name; added offline with the sale and created when
    it syncs. Admin customer search matches phone digits too.
  - Returns: scan the receipt barcode or type the receipt/order number; pick quantities, back on
    the shelf or damaged; refund in cash (out of the shift's drawer) or by the original card/wallet;
    return slip. Refund = what was paid for the items (after discounts, with added tax). A return
    larger than what's left is capped and flagged; one whose sale hasn't synced waits and retries.
    Exchange = a return, then a normal sale.
  - Store discounts: live automatic discounts and codes (not shipping or once-per-customer ones)
    applied on the register with the checkout engine, stopping at their end time even offline;
    uses counted at sync, an over-limit use recorded and flagged. Option picker, collection tabs.
  - Held sales (on the device), voided sales with a reason, manager approval with their own PIN
    (checked offline) for a manual discount above the register's limit (default 10%) or by staff
    without `pos.discount`, and for returns by staff without `pos.refund`. Voids and approvals go
    to the audit log: admin → Point of Sale → Sync flags → Voids & approvals.
  - Receipts: logo, Code 128 barcode, gift receipt, auto print; link `/receipt/<sale>?key=…`
    (the register makes the key); WhatsApp chat link with the number in international form; email
    and SMS sent by the server after sync (Settings → SMS: Twilio, or test mode).
- **Not in POS-2:** price overrides and opening the cash drawer without a sale (need the drawer
  integration in POS-4); store credit (POS-5); purchase history on the register (customer search
  shows the number of orders only).

### POS-3 — Reports and multi-shop control ✅ (done 2026-12-03)

- Reports: sales by day/location/register/staff/tender/product; shift history with cash differences;
  tax summary; online vs in-store.
- Per-location low-stock alerts and reorder list; stock count (cycle count) on the tablet with scanner.
- Register health in admin: last contact, unsynced count, app version; force refresh.
- Per-location product availability and per-location price overrides (optional).
- **Gate:** owner with two shops sees daily totals per shop and per cashier, and cash differences per shift.
- **As built:**
  - Point of Sale → Reports: period (today … last month, or dates, up to a year), shop, register
    and cashier filters. Sales "daily, per shop", "daily, per cashier", daily totals, by shop,
    register, cashier, payment method or product, with totals (sales, average sale, returns, net,
    discounts, tax). Days follow the store's time zone; sales count on the day the register made
    them, returns on the day and at the shop/register/cashier that took them. Shifts & cash: every
    shift with expected and counted cash, short/over/balanced. Online vs in store per day (store
    currency). Tax by rate and channel. Every table downloads as CSV.
  - Register health on Point of Sale → Registers: last contact, app version and how many sales
    or changes wait on the device (sent with every request). **Refresh** makes the device reload
    its settings and whole catalog at its next contact; it then offers to restart the app between
    sales to pick up a new version.
  - Stock counts on the register (staff with `inventory.adjust`): scan each item (each scan adds
    one) or type the number, works offline. At sync the shop's stock is set to the count, keeping
    anything that moved there after it (so a count made offline stays right); recorded as a
    "correction" movement with the register's name.
  - Inventory → Reorder: low and sold-out counts per location, and per location what's at or
    below its low-stock alert or sold out after selling in the last 30 days, with a suggested
    order (last 30 days' sales plus enough to get back above the alert). CSV.
- **Not in POS-3:** per-location availability and prices (optional; left until a merchant needs
  them); low-stock alerts by email (the reorder page and counts per location show them).

### POS-4 — Hardware and integrated payments ✅ (done 2026-12-03)

- ESC/POS printing over WebUSB/Web Bluetooth (faster, no print dialog), cash-drawer kick after cash.
- Camera barcode scanning for phones; label printing for barcodes from the admin.
- Customer-facing display (second tab/tablet showing the cart and QR).
- Integrated card payments where a provider offers an API-driven terminal or SoftPOS (to be chosen
  per country; for Pakistan evaluate bank/aggregator terminal APIs); dynamic QR with automatic
  confirmation where JazzCash/Easypaisa/Raast APIs allow.
- **Gate:** cash sale opens the drawer and prints without a dialog; one integrated provider
  confirms a payment without staff typing a reference. (Decision 2026-12-03: the integrated
  provider is the wallet QR with automatic confirmation, using the store's own JazzCash/Easypaisa
  connection; card stays on the bank's terminal as before.)
- **As built:**
  - Receipt printer per device (register → **Printer**): the print dialog (any printer, as
    before), or a thermal receipt printer on USB or Bluetooth (Chrome/Edge: WebUSB, Web
    Bluetooth). Receipts are sent as ESC/POS (80 mm or 58 mm paper; text kept to plain ASCII so
    every model prints it; Code 128 receipt barcode; cut). With a printer connected, a sale with
    cash opens the drawer on the printer's drawer port; with the register's auto-print on, the
    drawer pulse and the receipt go in one job. Test page, and **Open drawer** (no sale) for staff
    with `pos.cash_drawer`, recorded in the activity log. If the printer is unplugged, the cashier
    sees why and can print again.
  - Camera scanning (camera button next to the search box, and in stock counts): the browser's
    barcode reader where there is one (Chrome on Android/ChromeOS/Mac), otherwise a reader loaded
    only when needed (iPhone, iPad). Code 128, EAN-13/8, UPC, Code 39, QR.
  - Inventory → **Barcode labels**: find products, one label per item in stock to start (copies
    editable), A4 sticker sheets (24 or 40) or a label-printer roll (50 × 30, 40 × 25 mm), name and
    price optional. The barcode is the item's barcode, else its SKU. Code 128 now lives in
    `@cartforge/ui` (shared by receipts and labels).
  - Customer screen (register → **Customer screen**): `/pos/display` in a second window on the
    same device (a monitor or second screen facing the customer). It follows the cart and totals,
    shows the pay-by-phone QR, then "Thank you" with the change. Works offline; nothing leaves the
    device.
  - Pay by phone (wallet tender → **JazzCash QR** / **Easypaisa QR**, when the store has that
    provider turned on in Settings → Payments, PKR, register online): the register asks the API
    for a pay request (`pos_pay_intents`) and shows its link as a QR (also on the customer
    screen). The customer scans it, pays on JazzCash's/Easypaisa's own page (a fresh attempt
    each time they open it, so they can retry), and the wallet's verified answer marks it paid:
    JazzCash's signed return or IPN, Easypaisa's status inquiry (the register's polling asks
    Easypaisa every 10 s while waiting). The register checks every 2 s and, once paid, completes
    the sale by itself with the wallet's transaction id on the receipt. At sync the server checks
    the sale's QR was really paid, for that amount, and not used by another sale; otherwise the
    sale is kept and flagged "Payment not found". A QR lasts 30 minutes; a new QR for the same
    sale cancels the old one; "Take the wallet payment by hand" falls back to the POS-1 way.
- **Not in POS-4:** a card terminal or SoftPOS integration (card stays on the bank's machine
  with the slip number typed); Raast QR (needs a bank's API); a customer screen on a separate
  tablet (same device only for now: a second window on a monitor facing the customer). Bluetooth
  printers have to be chosen again after the browser restarts unless Chrome remembers them.
- **Still to check by hand:** an XP-80/Epson-style USB printer with a drawer, and a JazzCash
  sandbox payment from a phone.

### POS-5 — Growth (backlog)

Loyalty points, gift cards usable online and in-store, buy online / pick up in store, ship-from-store,
FBR (Pakistan) sales-tax invoice integration, multi-currency registers.

## 8. Testing

- Unit: checkout-engine parity tests for POS carts (tax incl./excl., discounts, split rounding);
  outbox/sync logic in `apps/pos` (Vitest + fake IndexedDB).
- API integration (Vitest, real Postgres): sale decrements stock only at the register's location;
  replayed sync creates one order; over-stock offline sale is accepted and flagged; split tenders sum
  to the total; shift expected cash = float + cash sales − change − cash out; revoked device refused;
  device of store A cannot touch store B.
- E2E (Playwright): pair → PIN → `context.setOffline(true)` → three sales incl. split → online →
  orders in admin with source POS and correct stock; close shift Z report.
- Manual device matrix per release: Android tablet (Chrome), iPad (Safari), Windows laptop (Edge),
  USB scanner, 80 mm printer.

## 9. Risks

| Risk                                           | Mitigation                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| iOS Safari evicts storage / limits PWAs        | Request persistent storage; re-download catalog on demand; warn on iPad when storage is not persistent   |
| Oversell across registers while offline        | Accept and flag; short delta interval; per-register warnings when local stock hits 0                     |
| Lost sales if a device dies offline            | Outbox written before receipt prints; warn after N unsynced sales or 24 h offline                        |
| Price/discount drift between device and server | Same engine on both sides; server records `total_mismatch` flag, never silently changes a completed sale |
| Thermal printer variety                        | Browser print first (works with any driver); ESC/POS later with a tested printer list                    |
