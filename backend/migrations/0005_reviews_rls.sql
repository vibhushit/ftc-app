-- ═══════════════════════════════════════════════════════════════════════════════
-- FTC — Migration 0005: Row Level Security (RLS) for Verified Reviews
-- ═══════════════════════════════════════════════════════════════════════════════
-- Purpose:
--   1. Allow SELECT on reviews for Supabase PostgREST queries (used by
--      getMyBookings / getMyJobs / getBookingById joins and public profiles).
--   2. Block direct client-side INSERT / UPDATE / DELETE via Supabase anon or
--      authenticated keys so all review writes must go through the Rust backend
--      (/api/reviews), which enforces ownership, completion status, and
--      atomic creator_profiles aggregate recalculation.

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Reviews are publicly readable" ON public.reviews;
CREATE POLICY "Reviews are publicly readable"
    ON public.reviews
    FOR SELECT
    USING (true);

