import { supabase } from '../supabase'

export interface SavedCreatorItem {
  creator_id: string
  created_at: string
  id: string
  handle: string
  name: string
  avatar_url: string | null
  discipline: string
  sub_skills: string[]
  city: string
  area: string
  starting_at: number
  avg_rating: number
  review_count: number
  portfolio_urls: string[]
  verification: string
  verified: boolean
  tagline: string
  travel_mode: string
  available_today: boolean
}

// ─── Toggle save (favorite) ───────────────────────────────────────────────────
export async function toggleFavorite(creatorId: string): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')

  const { data: existing, error: lookupError } = await (supabase.from('favorites') as any)
    .select('id')
    .eq('consumer_id', user.id)
    .eq('creator_id', creatorId)
    .maybeSingle()

  if (lookupError) throw lookupError

  if (existing) {
    const { error: deleteError } = await (supabase.from('favorites') as any)
      .delete()
      .eq('id', (existing as any).id)
    if (deleteError) throw deleteError
    return false
  } else {
    const { error: insertError } = await (supabase.from('favorites') as any)
      .insert({ consumer_id: user.id, creator_id: creatorId })
    // Ignore duplicate key error (23505) if two rapid taps raced
    if (insertError && insertError.code !== '23505') throw insertError
    return true
  }
}

// ─── My saved creators ────────────────────────────────────────────────────────
export async function getMyFavorites(): Promise<SavedCreatorItem[]> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data, error } = await (supabase.from('favorites') as any)
    .select(`
      creator_id,
      created_at,
      creator:creator_id (
        id,
        handle,
        tagline,
        discipline,
        sub_skills,
        city,
        area,
        starting_at,
        avg_rating,
        review_count,
        portfolio_urls,
        verification,
        travel_mode,
        available_today,
        users!inner (
          name,
          avatar_url,
          is_verified
        )
      )
    `)
    .eq('consumer_id', user.id)
    .order('created_at', { ascending: false })

  if (error) throw error

  return ((data || []) as any[])
    .filter((row) => Boolean(row.creator))
    .map((row) => {
      const c = row.creator
      const u = Array.isArray(c.users) ? c.users[0] : c.users
      return {
        creator_id: row.creator_id,
        created_at: row.created_at,
        id: c.id,
        handle: c.handle || '',
        name: u?.name || 'Creator',
        avatar_url: u?.avatar_url ?? null,
        discipline: c.discipline || 'Creator',
        sub_skills: Array.isArray(c.sub_skills) ? c.sub_skills : [],
        city: c.city || '',
        area: c.area || '',
        starting_at: Number(c.starting_at ?? 0),
        avg_rating: Number(c.avg_rating ?? 5.0),
        review_count: Number(c.review_count ?? 0),
        portfolio_urls: Array.isArray(c.portfolio_urls) ? c.portfolio_urls : [],
        verification: c.verification || 'phone',
        verified: Boolean(u?.is_verified || c.verification === 'vetted' || c.verification === 'id'),
        tagline: c.tagline || '',
        travel_mode: c.travel_mode || 'both',
        available_today: Boolean(c.available_today),
      }
    })
}

// ─── Is a creator saved? ──────────────────────────────────────────────────────
export async function isFavorited(creatorId: string): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false

  const { data } = await (supabase.from('favorites') as any)
    .select('id')
    .eq('consumer_id', user.id)
    .eq('creator_id', creatorId)
    .maybeSingle()

  return !!data
}
