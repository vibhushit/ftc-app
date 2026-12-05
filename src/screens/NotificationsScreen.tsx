import { ArrowLeft, Bell, CalendarCheck, Star, Loader2, CheckCheck } from 'lucide-react'
import { useAppStore } from '@/store/appStore'
import {
  useNotifications,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
} from '@/hooks/useNotifications'
import type { NotificationRow } from '@/lib/database.types'
import { cn } from '@/utils'

function formatRelativeTime(isoDate: string): string {
  try {
    const ms = Date.now() - new Date(isoDate).getTime()
    if (isNaN(ms) || ms < 0) return 'Just now'
    const mins = Math.floor(ms / 60_000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h ago`
    const days = Math.floor(hrs / 24)
    if (days === 1) return 'Yesterday'
    if (days < 7) return `${days}d ago`
    return new Date(isoDate).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
    })
  } catch {
    return ''
  }
}

export function NotificationsScreen() {
  const isAuthed = useAppStore(s => s.isAuthed)
  const isCreator = useAppStore(s => s.isCreator)
  const supabaseUserId = useAppStore(s => s.supabaseUserId)
  const dispatch = useAppStore(s => s.dispatch)
  const roleFilter = isCreator ? 'creator' : 'client'
  const { data: notifications = [], isLoading, error, refetch } = useNotifications(isAuthed, roleFilter)
  const markRead = useMarkNotificationRead(roleFilter)
  const markAllRead = useMarkAllNotificationsRead(roleFilter)

  const unreadCount = notifications.filter(n => !n.is_read).length

  const handleOpen = (n: NotificationRow) => {
    if (!n.is_read) {
      markRead.mutate(n.id)
    }

    let data: Record<string, any> = {}
    if (n.action_data && typeof n.action_data === 'object') {
      data = n.action_data as Record<string, any>
    } else if (typeof n.action_data === 'string') {
      try {
        const parsed = JSON.parse(n.action_data)
        if (parsed && typeof parsed === 'object') data = parsed
      } catch {}
    }

    const bookingId = data.booking_id || data.bookingId || (n.action_screen === 'bookingDetail' || n.action_screen === 'booking_detail' ? data.id : null)
    const creatorId = data.creator_id || data.creatorId || data.handle || (n.action_screen === 'creator' ? data.id : null)

    if (bookingId) {
      dispatch({
        type: 'OPEN_BOOKING',
        booking: { id: String(bookingId) } as any,
        prevScreen: 'home',
      })
      return
    }

    if (creatorId) {
      dispatch({
        type: 'OPEN_CREATOR',
        id: String(creatorId),
        prevScreen: 'home',
      })
      return
    }

    if (n.action_screen === 'bookings' || n.type === 'booking') {
      if (isCreator) {
        dispatch({ type: 'GO_TAB', tab: 'home' })
      } else {
        dispatch({ type: 'GO', screen: 'bookings', prevScreen: 'home' })
      }
      return
    }

    if (n.type === 'review') {
      if (isCreator && supabaseUserId) {
        dispatch({ type: 'OPEN_CREATOR', id: supabaseUserId, prevScreen: 'home' })
      } else {
        dispatch({ type: 'GO', screen: 'bookings', prevScreen: 'home' })
      }
      return
    }

    if (n.action_screen) {
      dispatch({ type: 'GO', screen: n.action_screen as any, prevScreen: 'home' })
    }
  }

  return (
    <div className="flex-1 flex flex-col bg-paper overflow-hidden h-full">
      {/* Header */}
      <div className="px-5 pt-4 pb-3 border-b border-line bg-paper flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => dispatch({ type: 'BACK' })}
            className="tap w-9 h-9 rounded-full border border-line grid place-items-center hover:bg-bone transition-colors"
            aria-label="Go back"
          >
            <ArrowLeft size={18} />
          </button>
          <h1 className="font-display text-2xl tracking-tight leading-none">Notifications</h1>
        </div>

        {isAuthed && unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllRead.mutate()}
            disabled={markAllRead.isPending}
            className="tap inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line text-[11.5px] font-medium text-obsidian/75 hover:bg-bone transition-colors disabled:opacity-50"
          >
            <CheckCheck size={13} />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      {/* Body */}
      {!isAuthed ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-bone border border-line grid place-items-center mb-3 text-obsidian/40">
            <Bell size={22} />
          </div>
          <h2 className="font-display text-lg text-obsidian">Sign in to view notifications</h2>
          <p className="text-[12.5px] text-obsidian/55 max-w-xs mt-1 mb-5">
            Booking updates and verified review alerts appear here.
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO', screen: 'login' })}
            className="tap px-5 py-2.5 rounded-full bg-obsidian text-paper text-[13px] font-medium hover:bg-obsidian/90 transition"
          >
            Sign In
          </button>
        </div>
      ) : isLoading ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-obsidian/50 gap-2">
          <Loader2 size={22} className="animate-spin" />
          <span className="text-[12px] font-mono">Loading notifications…</span>
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p className="text-[13px] text-rose-700 mb-3">Could not load notifications.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="tap px-4 py-2 rounded-xl border border-line text-[12px] font-mono hover:bg-bone transition"
          >
            Try Again
          </button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-bone border border-line grid place-items-center mb-3 text-obsidian/35">
            <Bell size={22} />
          </div>
          <h2 className="font-display text-lg text-obsidian">You're all caught up</h2>
          <p className="text-[12.5px] text-obsidian/55 max-w-xs mt-1 leading-relaxed">
            Booking updates and review alerts will appear here.
          </p>
        </div>
      ) : (
        <div className="app-scroll flex-1 min-h-0">
          <div className="max-w-2xl mx-auto divide-y divide-line/70 pb-12">
            {notifications.map((n) => {
              const isReview = n.type === 'review'
              const Icon = isReview ? Star : CalendarCheck
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleOpen(n)}
                  className={cn(
                    'tap w-full px-5 py-4 flex items-start gap-3.5 text-left transition-colors hover:bg-bone/50 cursor-pointer',
                    !n.is_read && 'bg-cream/40'
                  )}
                >
                  <div
                    className={cn(
                      'w-9 h-9 rounded-full grid place-items-center shrink-0 mt-0.5 border',
                      isReview
                        ? 'bg-amber-50 border-amber-200/80 text-amber-600'
                        : 'bg-bone border-line text-obsidian/75'
                    )}
                  >
                    <Icon size={15} className={isReview ? 'fill-amber-400 text-amber-500' : undefined} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-[13.5px] truncate', !n.is_read ? 'font-semibold text-obsidian' : 'font-medium text-obsidian/80')}>
                        {n.title}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-obsidian/45">
                          {formatRelativeTime(n.created_at)}
                        </span>
                        {!n.is_read && (
                          <span className="w-2 h-2 rounded-full bg-iris shrink-0" aria-label="Unread" />
                        )}
                      </div>
                    </div>
                    <p className="text-[12.5px] text-obsidian/65 mt-0.5 line-clamp-2 leading-relaxed">
                      {n.body}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

