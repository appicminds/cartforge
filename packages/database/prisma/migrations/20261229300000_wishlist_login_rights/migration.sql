-- Wishlist's own login (app_wishlist) gets exactly what its container uses on the main
-- system's tables (plan: "Each app's own database schema and login", release 3). Found by
-- running the Wishlist tests through its container on this login (TEST_APPS_APART=wishlist)
-- with every statement logged, and by reading its code for what the tests don't reach (the
-- back-in-stock and wishlist emails). Listed in docs/DEPLOY-SERVER.md, "Database logins".
--
-- Passwords, two-factor secrets and order keys stay out of reach: users, customers, orders and
-- order lines by column. Re-runnable (GRANT is), and skipped where the login doesn't exist (a
-- hosted database where the apps don't run apart).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_wishlist') THEN
    RAISE NOTICE 'No app_wishlist login here: skipped.';
    RETURN;
  END IF;

  -- Signing in a merchant: sessions, their account and their store role.
  GRANT SELECT ON public.sessions, public.store_memberships, public.roles TO app_wishlist;
  GRANT UPDATE (last_seen_at) ON public.sessions TO app_wishlist;
  GRANT SELECT (id, email, name, status) ON public.users TO app_wishlist;

  -- A signed-in shopper's list: their session and their email.
  GRANT SELECT ON public.customer_sessions TO app_wishlist;
  GRANT UPDATE (last_seen_at) ON public.customer_sessions TO app_wishlist;
  GRANT SELECT (id, store_id, email, first_name, accepts_marketing) ON public.customers
    TO app_wishlist;
  -- "Email me about this list" with marketing consent: a customer with that consent.
  GRANT INSERT (id, store_id, email, accepts_marketing, tags, created_at, updated_at)
    ON public.customers TO app_wishlist;
  GRANT UPDATE (accepts_marketing, updated_at) ON public.customers TO app_wishlist;

  -- The store, its domains, theme and the app's settings; the catalog and stock for the
  -- storefront hearts, the wishlist page and the emails.
  GRANT SELECT ON public.stores, public.store_apps, public.store_domains, public.themes,
    public.sales, public.markets, public.labels, public.categories, public.product_categories,
    public.products, public.product_variants, public.product_options,
    public.product_option_values, public.product_variant_option_values,
    public.product_tag_assignments, public.product_media, public.media_assets,
    public.inventory_levels, public.inventory_locations TO app_wishlist;
  GRANT UPDATE (settings, updated_at) ON public.store_apps TO app_wishlist;

  -- Back-in-stock requests ("Notify me"), and marking them sent.
  GRANT SELECT, INSERT ON public.stock_alerts TO app_wishlist;
  GRANT UPDATE (notified_at, created_at, customer_id) ON public.stock_alerts TO app_wishlist;

  -- The dashboard's sales from wishlist emails: when, how much and what was bought.
  GRANT SELECT (id, store_id, placed_at, total_minor, email) ON public.orders TO app_wishlist;
  GRANT SELECT (order_id, product_id) ON public.order_items TO app_wishlist;

  GRANT SELECT, INSERT ON public.audit_logs TO app_wishlist;
END $$;
