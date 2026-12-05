import { supabase } from '../supabase'
import type { NotificationRow } from '../database.types'

export type NotificationRoleFilter = 'client' | 'creator'

const CLIENT_ONLY_TITLES = [
  'leave a review',
  'booking confirmed',
  'booking accepted',
  'booking request declined',
  'booking declined',
  'booking completed',
  'session completed',
  'booking request expired',
  'booking window expired',
  'booking wrap-up expired',
]

const CREATOR_ONLY_TITLES = [
  'payment released',
  'new booking request',
  'new verified review',
  'new review',
]

export function matchesNotificationRole(n: NotificationRow, role?: NotificationRoleFilter): boolean {
  if (!role) return true

  let data: Record<string, any> = {}
  if (n.action_data && typeof n.action_data === 'object') {
    data = n.action_data as Record<string, any>
  } else if (typeof n.action_data === 'string') {
    try {
      const parsed = JSON.parse(n.action_data)
      if (parsed && typeof parsed === 'object') data = parsed
    } catch {}
  }

  // 1. Explicit role tag from backend takes precedence
  if (data.role === 'creator' || data.role === 'client') {
    return data.role === role
  }

  // 2. Legacy / DB-trigger rows without explicit role: classify by title/type
  const titleLower = (n.title || '').trim().toLowerCase()
  if (CLIENT_ONLY_TITLES.some(t => titleLower.includes(t))) {
    return role === 'client'
  }
  if (CREATOR_ONLY_TITLES.some(t => titleLower.includes(t))) {
    return role === 'creator'
  }
  if (n.type === 'payment') {
    return role === 'creator'
  }

  return true
}

// ─── Fetch notifications ──────────────────────────────────────────────────────
export async function getNotifications(
  limit = 30,
  onlyUnread = false,
  role?: NotificationRoleFilter
): Promise<NotificationRow[]> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  let q = (supabase.from('notifications') as any)
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(role ? limit * 2 : limit)

  if (onlyUnread) q = q.eq('is_read', false)

  const { data, error } = await q
  if (error) throw error
  const rows = (data || []) as NotificationRow[]
  return role ? rows.filter(n => matchesNotificationRole(n, role)).slice(0, limit) : rows
}

// ─── Unread count ─────────────────────────────────────────────────────────────
export async function getUnreadCount(role?: NotificationRoleFilter): Promise<number> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return 0

  if (!role) {
    const { count, error } = await (supabase.from('notifications') as any)
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_read', false)
    if (error) throw error
    return count ?? 0
  }

  const { data, error } = await (supabase.from('notifications') as any)
    .select('id, type, title, action_data')
    .eq('user_id', user.id)
    .eq('is_read', false)
    .limit(100)

  if (error) throw error
  return ((data || []) as NotificationRow[]).filter(n => matchesNotificationRole(n, role)).length
}

// ─── Mark read ────────────────────────────────────────────────────────────────
export async function markRead(ids: string[]) {
  const { error } = await (supabase.from('notifications') as any)
    .update({ is_read: true })
    .in('id', ids)
  if (error) throw error
}

export async function markAllRead(role?: NotificationRoleFilter) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return

  if (!role) {
    const { error } = await (supabase.from('notifications') as any)
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('is_read', false)

    if (error) throw error
    return
  }

  const { data, error } = await (supabase.from('notifications') as any)
    .select('id, type, title, action_data')
    .eq('user_id', user.id)
    .eq('is_read', false)
    .limit(200)

  if (error) throw error

  const matchingIds = ((data || []) as NotificationRow[])
    .filter(n => matchesNotificationRole(n, role))
    .map(n => n.id)

  if (matchingIds.length > 0) {
    await markRead(matchingIds)
  }
}

// ─── Subscribe to realtime notifications ─────────────────────────────────────
export function subscribeToNotifications(userId: string, onNew: (n: NotificationRow) => void) {
  return supabase
    .channel(`notifications-${userId}`)
    .on('postgres_changes', {
      event:  'INSERT',
      schema: 'public',
      table:  'notifications',
      filter: `user_id=eq.${userId}`,
    }, payload => onNew(payload.new as NotificationRow))
    .subscribe()
}
