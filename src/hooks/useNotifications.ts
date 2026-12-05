import { useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import * as notificationsApi from '@/lib/api/notifications'
import type { NotificationRoleFilter } from '@/lib/api/notifications'
import type { NotificationRow } from '@/lib/database.types'
import { supabase } from '@/lib/supabase'

const NOTIF_KEYS = {
  all:    ['notifications'] as const,
  list:   (role?: NotificationRoleFilter) => ['notifications', 'list', role ?? 'all'] as const,
  unread: (role?: NotificationRoleFilter) => ['notifications', 'unread', role ?? 'all'] as const,
}

export function useNotifications(enabled = true, role?: NotificationRoleFilter) {
  return useQuery({
    queryKey:  NOTIF_KEYS.list(role),
    queryFn:   () => notificationsApi.getNotifications(30, false, role),
    staleTime: 30_000,
    enabled,
  })
}

export function useUnreadNotificationCount(enabled = true, role?: NotificationRoleFilter) {
  return useQuery({
    queryKey:  NOTIF_KEYS.unread(role),
    queryFn:   () => notificationsApi.getUnreadCount(role),
    staleTime: 30_000,
    enabled,
  })
}

export function useMarkNotificationRead(role?: NotificationRoleFilter) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => notificationsApi.markRead([id]),
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: NOTIF_KEYS.all })

      const prevList = qc.getQueryData<NotificationRow[]>(NOTIF_KEYS.list(role))
      const prevUnread = qc.getQueryData<number>(NOTIF_KEYS.unread(role))

      let wasUnread = false
      qc.setQueryData<NotificationRow[]>(NOTIF_KEYS.list(role), (old = []) =>
        old.map((n) => {
          if (n.id === id && !n.is_read) {
            wasUnread = true
            return { ...n, is_read: true }
          }
          return n
        })
      )

      if (wasUnread && typeof prevUnread === 'number') {
        qc.setQueryData<number>(NOTIF_KEYS.unread(role), Math.max(0, prevUnread - 1))
      }

      return { prevList, prevUnread }
    },
    onError: (_err, _id, ctx) => {
      if (ctx?.prevList !== undefined) qc.setQueryData(NOTIF_KEYS.list(role), ctx.prevList)
      if (ctx?.prevUnread !== undefined) qc.setQueryData(NOTIF_KEYS.unread(role), ctx.prevUnread)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: NOTIF_KEYS.all })
    },
  })
}

export function useMarkAllNotificationsRead(role?: NotificationRoleFilter) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => notificationsApi.markAllRead(role),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: NOTIF_KEYS.all })

      const prevList = qc.getQueryData<NotificationRow[]>(NOTIF_KEYS.list(role))
      const prevUnread = qc.getQueryData<number>(NOTIF_KEYS.unread(role))

      qc.setQueryData<NotificationRow[]>(NOTIF_KEYS.list(role), (old = []) =>
        old.map((n) => (n.is_read ? n : { ...n, is_read: true }))
      )
      qc.setQueryData<number>(NOTIF_KEYS.unread(role), 0)

      return { prevList, prevUnread }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevList !== undefined) qc.setQueryData(NOTIF_KEYS.list(role), ctx.prevList)
      if (ctx?.prevUnread !== undefined) qc.setQueryData(NOTIF_KEYS.unread(role), ctx.prevUnread)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: NOTIF_KEYS.all })
    },
  })
}

/**
 * Mounts a single Supabase Realtime listener for `public.notifications` INSERTs
 * for the authenticated user. Zero polling.
 */
export function useNotificationsRealtime(userId: string | null) {
  const qc = useQueryClient()

  useEffect(() => {
    if (!userId) return

    const channel = notificationsApi.subscribeToNotifications(userId, (newNotif) => {
      qc.invalidateQueries({ queryKey: NOTIF_KEYS.all })
      if (newNotif.type === 'booking') {
        qc.invalidateQueries({ queryKey: ['bookings'] })
      } else if (newNotif.type === 'review') {
        qc.invalidateQueries({ queryKey: ['reviews'] })
        qc.invalidateQueries({ queryKey: ['creators'] })
      }
    })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId, qc])
}
