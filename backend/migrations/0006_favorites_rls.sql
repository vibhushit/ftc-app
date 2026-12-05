-- ═══════════════════════════════════════════════════════════════════════════════
-- FTC — Migration 0006: Favorites (Wishlist) Constraints & Row Level Security
-- ═══════════════════════════════════════════════════════════════════════════════

-- 1. Ensure favorites table exists
CREATE TABLE IF NOT EXISTS public.favorites (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    consumer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    creator_id UUID NOT NULL REFERENCES public.creator_profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Ensure unique (consumer_id, creator_id) constraint to prevent duplicates
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.favorites'::regclass
          AND contype = 'u'
    ) THEN
        ALTER TABLE public.favorites
            ADD CONSTRAINT favorites_consumer_creator_unique UNIQUE (consumer_id, creator_id);
    END IF;
END $$;

-- 3. Index for fast consumer wishlist lookups
CREATE INDEX IF NOT EXISTS idx_favorites_consumer_id
    ON public.favorites(consumer_id, created_at DESC);

-- 4. Enable strict owner-only RLS policies
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own favorites" ON public.favorites;
CREATE POLICY "Users can view their own favorites"
    ON public.favorites
    FOR SELECT
    USING (auth.uid() = consumer_id);

DROP POLICY IF EXISTS "Users can add their own favorites" ON public.favorites;
CREATE POLICY "Users can add their own favorites"
    ON public.favorites
    FOR INSERT
    WITH CHECK (auth.uid() = consumer_id);

DROP POLICY IF EXISTS "Users can remove their own favorites" ON public.favorites;
CREATE POLICY "Users can remove their own favorites"
    ON public.favorites
    FOR DELETE
    USING (auth.uid() = consumer_id);

