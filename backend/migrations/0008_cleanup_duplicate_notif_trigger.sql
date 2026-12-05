-- ═══════════════════════════════════════════════════════════════════════════════
-- FTC — Migration 0008: Remove Duplicate Booking Notification Trigger
-- ═══════════════════════════════════════════════════════════════════════════════
-- Purpose:
--   `supabase/migrations/004_functions.sql` installed `trg_notify_booking` on
--   `public.bookings`, which emits legacy notifications (`Leave a review`,
--   `Booking cancelled`, `Payment released`) without `action_data.role` and
--   duplicates notifications emitted by the Rust backend.
--   Dropping `trg_notify_booking` makes the Rust backend the single source of
--   truth (while keeping `trg_award_coins` untouched).

DROP TRIGGER IF EXISTS trg_notify_booking ON public.bookings;

-- Back-tag any legacy rows missing `action_data.role` so role filtering is exact
UPDATE public.notifications
SET
    action_data = COALESCE(action_data, '{}'::jsonb) || '{"role": "client"}'::jsonb,
    action_screen = CASE
        WHEN action_screen = 'reviews' THEN 'bookingDetail'
        ELSE action_screen
    END
WHERE (action_data->>'role') IS NULL
  AND (
    LOWER(title) IN ('leave a review', 'booking confirmed', 'booking cancelled')
  );

UPDATE public.notifications
SET action_data = COALESCE(action_data, '{}'::jsonb) || '{"role": "creator"}'::jsonb
WHERE (action_data->>'role') IS NULL
  AND LOWER(title) = 'payment released';

