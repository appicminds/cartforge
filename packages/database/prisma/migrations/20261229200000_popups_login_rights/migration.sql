-- Popups' own login (app_popups) gets exactly what its container uses on the main system's
-- tables (plan: "Each app's own database schema and login", release 2). Found by running the
-- Popups tests through its container on this login (TEST_APPS_APART=popups) with every
-- statement logged; listed in docs/DEPLOY-SERVER.md, "Database logins".
--
-- Passwords and two-factor secrets stay out of reach: users and customers by column, and
-- orders only for the dashboard's sales figure. Re-runnable (GRANT is), and skipped where the
-- login doesn't exist (a hosted database where the apps don't run apart).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_popups') THEN
    RAISE NOTICE 'No app_popups login here: skipped.';
    RETURN;
  END IF;

  -- Signing in a merchant: sessions, their account and their store role.
  GRANT SELECT ON public.sessions, public.store_memberships, public.roles TO app_popups;
  GRANT UPDATE (last_seen_at) ON public.sessions TO app_popups;
  GRANT SELECT (id, email, name, status) ON public.users TO app_popups;

  -- The store, its domains, theme and installed apps; the catalog for the storefront forms
  -- and the emails (logo, product photos).
  GRANT SELECT ON public.stores, public.store_apps, public.store_domains, public.themes,
    public.sales, public.products, public.product_variants, public.product_media,
    public.media_assets TO app_popups;

  -- Signup codes: a discount per form or per subscriber, and their use for the dashboard.
  GRANT SELECT, INSERT ON public.discounts TO app_popups;
  GRANT SELECT ON public.discount_redemptions TO app_popups;
  GRANT SELECT (id, store_id, placed_at, total_minor) ON public.orders TO app_popups;

  -- A subscriber becomes a customer who accepts marketing.
  GRANT SELECT (id, store_id, email, first_name, last_name, phone, accepts_marketing)
    ON public.customers TO app_popups;
  GRANT INSERT (id, store_id, email, first_name, last_name, phone, accepts_marketing, tags,
    created_at, updated_at) ON public.customers TO app_popups;
  GRANT UPDATE (first_name, phone, accepts_marketing, updated_at) ON public.customers
    TO app_popups;

  -- The merchant's changes are recorded in the audit log.
  GRANT SELECT, INSERT ON public.audit_logs TO app_popups;
END $$;
