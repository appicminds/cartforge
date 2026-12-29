-- Each store app's tables move into its own schema (plan: "Each app's own database schema
-- and login", release 1). SET SCHEMA only changes the catalog: no data is copied, rows,
-- indexes, constraints and links to the main tables stay as they are, so it's instant.
--
-- Safe on the live database and re-runnable: each step checks what is already there.
-- The old names stay as views in public, so containers still running the previous release
-- keep working during the update. A later release drops them (two-step, AGENTS.md).
--
-- The logins (app_reviews, app_popups, app_wishlist) are created without a password and
-- can't sign in yet: the migrate step sets their passwords from the server's secrets.
-- Here they get their own schema only; each app's rights on main tables come with the
-- release that switches it to its own login.

-- ── reviews ──
CREATE SCHEMA IF NOT EXISTS "reviews";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'reviews') THEN
    ALTER TABLE public."reviews" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."reviews" AS SELECT * FROM "reviews"."reviews";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_votes') THEN
    ALTER TABLE public."review_votes" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_votes" AS SELECT * FROM "reviews"."review_votes";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_reports') THEN
    ALTER TABLE public."review_reports" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_reports" AS SELECT * FROM "reviews"."review_reports";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_attributes') THEN
    ALTER TABLE public."review_attributes" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_attributes" AS SELECT * FROM "reviews"."review_attributes";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_attribute_values') THEN
    ALTER TABLE public."review_attribute_values" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_attribute_values" AS SELECT * FROM "reviews"."review_attribute_values";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_media') THEN
    ALTER TABLE public."review_media" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_media" AS SELECT * FROM "reviews"."review_media";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_requests') THEN
    ALTER TABLE public."review_requests" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_requests" AS SELECT * FROM "reviews"."review_requests";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_email_events') THEN
    ALTER TABLE public."review_email_events" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_email_events" AS SELECT * FROM "reviews"."review_email_events";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_unsubscribes') THEN
    ALTER TABLE public."review_unsubscribes" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_unsubscribes" AS SELECT * FROM "reviews"."review_unsubscribes";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'product_questions') THEN
    ALTER TABLE public."product_questions" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."product_questions" AS SELECT * FROM "reviews"."product_questions";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'review_highlights') THEN
    ALTER TABLE public."review_highlights" SET SCHEMA "reviews";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."review_highlights" AS SELECT * FROM "reviews"."review_highlights";

-- ── popups ──
CREATE SCHEMA IF NOT EXISTS "popups";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'signup_forms') THEN
    ALTER TABLE public."signup_forms" SET SCHEMA "popups";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."signup_forms" AS SELECT * FROM "popups"."signup_forms";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'form_signups') THEN
    ALTER TABLE public."form_signups" SET SCHEMA "popups";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."form_signups" AS SELECT * FROM "popups"."form_signups";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'form_daily_stats') THEN
    ALTER TABLE public."form_daily_stats" SET SCHEMA "popups";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."form_daily_stats" AS SELECT * FROM "popups"."form_daily_stats";

-- ── wishlist ──
CREATE SCHEMA IF NOT EXISTS "wishlist";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'wishlists') THEN
    ALTER TABLE public."wishlists" SET SCHEMA "wishlist";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."wishlists" AS SELECT * FROM "wishlist"."wishlists";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'wishlist_items') THEN
    ALTER TABLE public."wishlist_items" SET SCHEMA "wishlist";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."wishlist_items" AS SELECT * FROM "wishlist"."wishlist_items";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'wishlist_emails') THEN
    ALTER TABLE public."wishlist_emails" SET SCHEMA "wishlist";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."wishlist_emails" AS SELECT * FROM "wishlist"."wishlist_emails";
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'wishlist_unsubscribes') THEN
    ALTER TABLE public."wishlist_unsubscribes" SET SCHEMA "wishlist";
  END IF;
END $$;
CREATE OR REPLACE VIEW public."wishlist_unsubscribes" AS SELECT * FROM "wishlist"."wishlist_unsubscribes";

-- ── Logins ──
-- Roles are shared by every database on the server (the updater's rehearsal copy too), so
-- each is created only once. Where this login may not create roles (a hosted database such
-- as Neon), this part is skipped: there the apps don't run apart and use the main login.
DO $$
DECLARE
  app text;
  login text;
BEGIN
  FOREACH app IN ARRAY ARRAY['reviews', 'popups', 'wishlist'] LOOP
    login := 'app_' || app;
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = login) THEN
        EXECUTE format('CREATE ROLE %I NOLOGIN', login);
      END IF;
      EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), login);
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', app, login);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I', app, login);
      -- Tables added to the schema later get the same rights.
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', app, login);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Login % not set up: this database login may not create roles.', login;
    END;
  END LOOP;
END $$;
