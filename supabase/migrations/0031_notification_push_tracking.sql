-- Vellum Migration 0031: Web Push Dispatch Tracking
-- Strictly additive & idempotent — tracks push delivery per notification row.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS push_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_notifications_pending_push
  ON public.notifications(household_id, user_id, created_at DESC)
  WHERE push_sent_at IS NULL;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
