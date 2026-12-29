-- The last step of "Each app's own database schema and login" (release 5): the old table names
-- go. Release 1 moved each app's tables into its own schema and left a view under each old
-- name in public, so the containers of the release before it kept working. Every container
-- since uses the schema names, so nothing reads these views any more.
--
-- Only views are dropped, never a table: the DO block checks each name is a view in public
-- before dropping it. Re-runnable.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'reviews', 'review_votes', 'review_reports', 'review_attributes',
    'review_attribute_values', 'review_media', 'review_requests', 'review_email_events',
    'review_unsubscribes', 'product_questions', 'review_highlights', 'signup_forms',
    'form_signups', 'form_daily_stats', 'wishlists', 'wishlist_items', 'wishlist_emails',
    'wishlist_unsubscribes'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = t) THEN
      EXECUTE format('DROP VIEW public.%I', t);
    END IF;
  END LOOP;
END $$;
