-- Reviews' own login (app_reviews) gets exactly what its container uses on the main system's
-- tables (plan: "Each app's own database schema and login", release 4). Found by running the
-- Reviews tests through its container on this login (TEST_APPS_APART=reviews) with every
-- statement logged, and by reading its code for what the tests don't reach (the unused-photo
-- sweep, resetting product ratings). Listed in docs/DEPLOY-SERVER.md, "Database logins".
--
-- Passwords, two-factor secrets and order keys stay out of reach: users, customers, orders and
-- order lines by column. Re-runnable (GRANT is), and skipped where the login doesn't exist (a
-- hosted database where the apps don't run apart).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_reviews') THEN
    RAISE NOTICE 'No app_reviews login here: skipped.';
    RETURN;
  END IF;

  -- Signing in a merchant: sessions, their account and their store role.
  GRANT SELECT ON public.sessions, public.store_memberships, public.roles TO app_reviews;
  GRANT UPDATE (last_seen_at) ON public.sessions TO app_reviews;
  GRANT SELECT (id, email, name, status) ON public.users TO app_reviews;

  -- A signed-in shopper writing a review or asking a question.
  GRANT SELECT ON public.customer_sessions TO app_reviews;
  GRANT UPDATE (last_seen_at) ON public.customer_sessions TO app_reviews;
  GRANT SELECT (id, store_id, email) ON public.customers TO app_reviews;

  -- The store, its domains, sales and the app's settings. "Add to theme" locks the store row
  -- (FOR UPDATE needs an update right; updated_at is the narrowest) and edits the themes and
  -- the All reviews page.
  GRANT SELECT ON public.stores, public.store_apps, public.store_domains, public.sales,
    public.themes, public.pages TO app_reviews;
  GRANT UPDATE (updated_at) ON public.stores TO app_reviews;
  GRANT UPDATE (settings, updated_at) ON public.store_apps TO app_reviews;
  GRANT UPDATE (data, live_data, updated_at) ON public.themes TO app_reviews;
  GRANT INSERT ON public.pages TO app_reviews;
  GRANT UPDATE (published, updated_at) ON public.pages TO app_reviews;

  -- The catalog for the widgets and the Google Shopping feed; the stars kept on each product.
  GRANT SELECT ON public.products, public.product_variants, public.product_media TO app_reviews;
  GRANT UPDATE (rating_avg, rating_count, updated_at) ON public.products TO app_reviews;

  -- Review photos and videos: stored like every upload, and unused ones swept.
  GRANT SELECT, INSERT ON public.media_assets, public.media_derivatives TO app_reviews;
  GRANT UPDATE (deleted_at, updated_at) ON public.media_assets TO app_reviews;
  GRANT SELECT, INSERT, DELETE ON public.media_references TO app_reviews;

  -- Thank-you discounts for photo reviews.
  GRANT SELECT, INSERT ON public.discounts TO app_reviews;

  -- Review requests after an order ships or arrives, a note on the order's timeline, and the
  -- dashboard's sales from review emails.
  GRANT SELECT (id, store_id, customer_id, email, name, status, placed_at, billing_address,
    shipping_address, total_minor, store_total_minor, refunded_minor, fx_rate)
    ON public.orders TO app_reviews;
  GRANT SELECT (id, order_id, product_id, variant_id, product_title, variant_title, quantity,
    created_at) ON public.order_items TO app_reviews;
  GRANT SELECT ON public.fulfillments TO app_reviews;
  GRANT SELECT, INSERT ON public.order_events TO app_reviews;

  -- Events for the rest of the system, and the audit log.
  GRANT SELECT, INSERT ON public.outbox_events, public.audit_logs TO app_reviews;
END $$;
