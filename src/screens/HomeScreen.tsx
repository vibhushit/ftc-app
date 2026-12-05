import { useState, useMemo } from 'react'
import { Heart, Bell, Search, SlidersHorizontal, ChevronRight, MessageCircle, ArrowRight, ShieldCheck, Star, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { CreatorCardLarge } from '@/components/creator/CreatorCardLarge'
import { useAppStore } from '@/store/appStore'
import { DISCIPLINE_CONFIG } from '@/data/creators'
import { inr } from '@/data/constants'
import { CreatorPipelineHome } from './CreatorPipelineHome'
import { useHomeCreators, useSavedCreators, useToggleFavorite } from '@/hooks/useCreators'
import { useUnreadNotificationCount } from '@/hooks/useNotifications'
import { useMyBookings } from '@/hooks/useBookings'
import { ReviewModal } from '@/components/review/ReviewModal'
import type { Creator } from '@/types/bindings'

export function HomeScreen() {
  const qc = useQueryClient()
  const isAuthed = useAppStore(s => s.isAuthed)
  const isCreator = useAppStore(s => s.isCreator)
  const campaigns = useAppStore(s => s.campaigns)
  const userName = useAppStore(s => s.user?.name)
  const { data: savedCreators = [] } = useSavedCreators(isAuthed && !isCreator)
  const { data: unreadNotifCount = 0 } = useUnreadNotificationCount(isAuthed && !isCreator, 'client')
  const toggleFavorite = useToggleFavorite()
  const savedIds = useMemo(() => new Set(savedCreators.map(s => s.creator_id)), [savedCreators])
  const savedCount = savedCreators.length
  const lastBooking = useAppStore(s => s.lastBooking)
  const dispatch = useAppStore(s => s.dispatch)

  const { data: creatorsData, isLoading: loading } = useHomeCreators(!isCreator)
  const creators = (creatorsData as Creator[]) ?? []

  // Check bookings for next-visit review trigger (Client only)
  const { data: myBookings } = useMyBookings({ enabled: isAuthed && !isCreator })
  const [dismissedReviewBookingId, setDismissedReviewBookingId] = useState<string | null>(null)
  const [reviewModalBooking, setReviewModalBooking] = useState<any | null>(null)

  const pendingReviewBooking = useMemo(() => {
    if (!isAuthed || isCreator || !myBookings || myBookings.length === 0) return null
    // Single most recent completed booking without a verified review rating
    const found = myBookings.find(
      (b: any) => b.status === 'completed' && !b.review_rating && b.id !== dismissedReviewBookingId
    )
    return found || null
  }, [isAuthed, isCreator, myBookings, dismissedReviewBookingId])

  if (isCreator) return <CreatorPipelineHome />

  const featured = creators
  const rising = creators.slice(0, 4)
  const liveCampaigns = campaigns.slice(0, 3)

  return (
    <div className="flex-1 flex flex-col bg-paper overflow-hidden">
      <div className="px-5 pt-3 pb-4 flex items-center justify-between">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-obsidian/50">Mumbai · Thursday</div>
          <div className="font-display text-xl tracking-tight mt-0.5">
            Good morning, <span className="italic">{userName ? userName.split(' ')[0] : 'there'}</span>.
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isAuthed ? (
            <button
              onClick={() => dispatch({ type: 'GO', screen: 'login' })}
              className="tap px-4 py-2 rounded-full bg-obsidian text-paper text-[12.5px] font-semibold hover:bg-obsidian/90 transition shadow-xs cursor-pointer"
            >
              Sign In
            </button>
          ) : (
            <>
              <button onClick={() => dispatch({ type: 'GO', screen: 'saved' })} className="tap w-10 h-10 rounded-full border border-line grid place-items-center relative cursor-pointer">
                <Heart size={18} />
                {savedCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 bg-acid text-obsidian text-[9px] font-bold rounded-full grid place-items-center">
                    {savedCount}
                  </span>
                )}
              </button>
              <button onClick={() => dispatch({ type: 'GO', screen: 'notifications' })} className="tap w-10 h-10 rounded-full border border-line grid place-items-center relative cursor-pointer" aria-label="Notifications">
                <Bell size={18} />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 bg-danger text-paper text-[9px] font-bold rounded-full grid place-items-center">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="app-scroll pb-nav">
        {/* Search bar */}
        <div className="px-5 mb-6">
          <button onClick={() => dispatch({ type: 'GO', screen: 'discover' })} className="tap w-full flex items-center gap-3 bg-bone border border-line rounded-2xl px-4 py-4 text-left">
            <Search size={18} className="text-obsidian/40" />
            <span className="flex-1 text-[14px] text-obsidian/40">Search for a tattoo artist in Bandra…</span>
            <div className="w-8 h-8 rounded-xl bg-obsidian grid place-items-center">
              <SlidersHorizontal size={14} className="text-paper" />
            </div>
          </button>
        </div>

        {/* Category pills */}
        <div className="mb-6">
          <div className="flex gap-2 overflow-x-auto no-scrollbar px-5 pb-2">
            {Object.keys(DISCIPLINE_CONFIG).slice(0, 8).map(d => (
              <button
                key={d}
                onClick={() => { dispatch({ type: 'SET_FILTER', patch: { discipline: d } }); dispatch({ type: 'GO', screen: 'discover' }) }}
                className="tap flex flex-col items-center gap-1.5 shrink-0 w-16"
              >
                <div className="w-14 h-14 rounded-2xl bg-bone border border-line grid place-items-center">
                  <span className="text-xl">
                    {d === 'Photography' ? '📸' : d === 'Videography' ? '🎬' : d === 'UI/UX' ? '💻' : d === 'Music' ? '🎵' : d === 'Tattoo' ? '🖊️' : d === 'Illustration' ? '🎨' : d === 'Writing' ? '✍️' : '💃'}
                  </span>
                </div>
                <span className="text-[10px] font-medium text-obsidian/70 text-center leading-tight">{d}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Next-Visit Review Trigger (Single most recent unreviewed session) */}
        {pendingReviewBooking && (
          <div className="px-5 mb-5 animate-fade-in">
            <div className="p-4 rounded-3xl bg-amber-50/90 border border-amber-200/80 shadow-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-amber-100 border border-amber-200 text-amber-700 grid place-items-center shrink-0">
                  <Star size={18} className="fill-amber-400 text-amber-500" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-[13px] text-amber-950 truncate">
                    Your session with {pendingReviewBooking.creator?.name || 'your creator'} is complete
                  </div>
                  <p className="text-[11.5px] text-amber-900/70 truncate">
                    Tap to rate your experience and support their profile.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setReviewModalBooking(pendingReviewBooking)}
                  className="tap px-3.5 py-1.5 rounded-full bg-obsidian text-paper text-[11.5px] font-medium shadow-2xs hover:bg-obsidian/90 active:scale-95 transition-all"
                >
                  Rate Now
                </button>
                <button
                  onClick={() => setDismissedReviewBookingId(pendingReviewBooking.id)}
                  className="tap w-7 h-7 rounded-full text-amber-800/50 hover:text-amber-900 grid place-items-center transition-colors"
                  aria-label="Dismiss review prompt"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Active Booking Banner / Explore Banner */}
        <div className="px-5 mb-8">
          {lastBooking ? (
            <div className="rounded-3xl bg-obsidian text-paper p-5 relative overflow-hidden shadow-md">
              <div className="absolute top-0 right-0 w-40 h-40 dots-acid opacity-20 pointer-events-none" style={{ transform: 'translate(25%, -25%)' }} />
              <div className="relative">
                <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.14em] text-acid mb-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-acid animate-pulse" />
                  Upcoming Confirmed Booking
                </div>
                <div className="font-display text-2xl tracking-tight">{lastBooking.projectType} with {lastBooking.clientName}</div>
                <div className="text-[12px] text-paper/70 mt-1">{lastBooking.date} · {inr(lastBooking.price)}</div>
                <div className="flex items-center gap-3 mt-5">
                  <img src={lastBooking.clientAvatar} className="w-10 h-10 rounded-full object-cover border-2 border-paper" alt="" />
                  <div className="flex-1 flex gap-2">
                    <button
                      disabled
                      title="Messaging coming soon"
                      className="tap flex-1 py-2.5 rounded-xl bg-paper/5 text-paper/30 text-[12px] font-medium flex items-center justify-center gap-1 opacity-40 cursor-not-allowed"
                    >
                      <MessageCircle size={13} /> Message
                    </button>
                    <button onClick={() => dispatch({ type: 'GO', screen: 'bookings' })} className="tap flex-1 py-2.5 rounded-xl bg-acid text-obsidian text-[12px] font-semibold flex items-center justify-center gap-1 hover:bg-acid/90 transition cursor-pointer">
                      Details <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl bg-obsidian text-paper p-6 relative overflow-hidden shadow-md">
              <div className="absolute top-0 right-0 w-48 h-48 dots-acid opacity-15 pointer-events-none" style={{ transform: 'translate(25%, -25%)' }} />
              <div className="relative">
                <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.14em] text-acid mb-2">
                  <ShieldCheck size={13} className="text-acid" /> 100% Escrow Protected
                </div>
                <div className="font-display text-2xl tracking-tight">
                  Connect with verified creators
                </div>
                <p className="text-[12.5px] text-paper/70 mt-1 max-w-sm leading-relaxed">
                  Browse top photographers and videographers across Delhi NCR & Mumbai. Transparent pricing with verified escrow protection.
                </p>
                <div className="mt-5">
                  <button
                    onClick={() => dispatch({ type: 'GO', screen: 'discover' })}
                    className="tap px-5 py-3 rounded-2xl bg-acid text-obsidian font-semibold text-[13px] inline-flex items-center gap-2 hover:bg-acid/90 transition cursor-pointer"
                  >
                    <span>Browse Creators</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Featured creators */}
        <div className="mb-8">
          <div className="flex items-end justify-between px-5 mb-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-obsidian/50">Featured Creators</div>
              <div className="font-display text-xl tracking-tight mt-0.5">Top-booked <span className="italic">creators</span></div>
            </div>
            {featured.length > 0 && (
              <button onClick={() => dispatch({ type: 'GO', screen: 'discover' })} className="tap flex items-center gap-0.5 text-[12px] font-medium text-iris">
                See all <ChevronRight size={13} />
              </button>
            )}
          </div>
          {loading ? (
            <div className="flex gap-3 overflow-x-auto no-scrollbar px-5 pb-2 md:grid md:grid-cols-3 lg:grid-cols-4 md:gap-4 md:overflow-visible md:px-5">
              {[1, 2, 3, 4].map(idx => (
                <div key={idx} className="shrink-0 w-[240px] md:w-full md:shrink animate-pulse">
                  <div className="aspect-[3/4] rounded-2xl bg-bone/70 border border-line" />
                  <div className="pt-2.5 space-y-1.5">
                    <div className="h-3.5 bg-bone rounded-md w-3/4" />
                    <div className="h-3 bg-bone rounded-md w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : featured.length === 0 ? (
            <div className="mx-5 p-6 rounded-3xl bg-bone border border-line text-center">
              <div className="text-3xl mb-2">✨</div>
              <div className="font-display text-lg tracking-tight mb-1">Explore Creators</div>
              <p className="text-[12.5px] text-obsidian/60 max-w-xs mx-auto mb-4">
                Discover exceptional photographers, videographers, and stylists on FTC.
              </p>
              <button
                onClick={() => dispatch({ type: 'GO', screen: 'discover' })}
                className="tap px-5 py-2.5 rounded-2xl bg-obsidian text-paper text-[13px] font-semibold hover:bg-obsidian/90 transition"
              >
                Browse All Creators
              </button>
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto no-scrollbar px-5 pb-2 md:grid md:grid-cols-3 lg:grid-cols-4 md:gap-4 md:overflow-visible md:px-5">
              {featured.map(c => (
                <CreatorCardLarge
                  key={c.id}
                  c={c}
                  isSaved={savedIds.has(c.id)}
                  onOpen={() => dispatch({ type: 'OPEN_CREATOR', id: c.handle || c.id })}
                  onToggleSave={() => {
                    if (!isAuthed) {
                      dispatch({ type: 'GO', screen: 'login' })
                      return
                    }
                    toggleFavorite.mutate(c.id)
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Rising stars */}
        {rising.length > 0 && (
          <div className="mb-8">
            <div className="flex items-end justify-between px-5 mb-3">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-obsidian/50">Rising stars · 30d</div>
                <div className="font-display text-xl tracking-tight mt-0.5">New & <span className="italic">climbing fast</span></div>
              </div>
            </div>
            <div className="flex gap-3 overflow-x-auto no-scrollbar px-5 pb-2 md:grid md:grid-cols-3 lg:grid-cols-4 md:gap-4 md:overflow-visible md:px-5">
              {rising.map(c => (
                <CreatorCardLarge
                  key={c.id}
                  c={c}
                  isSaved={savedIds.has(c.id)}
                  onOpen={() => dispatch({ type: 'OPEN_CREATOR', id: c.handle || c.id })}
                  onToggleSave={() => {
                    if (!isAuthed) {
                      dispatch({ type: 'GO', screen: 'login' })
                      return
                    }
                    toggleFavorite.mutate(c.id)
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Active campaigns preview */}
        {liveCampaigns.length > 0 && (
          <div className="px-5 mb-8">
            <div className="flex items-end justify-between mb-3">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-obsidian/50">Open briefs</div>
                <div className="font-display text-xl tracking-tight mt-0.5">Brand <span className="italic">campaigns</span></div>
              </div>
              <button onClick={() => dispatch({ type: 'GO', screen: 'campaigns' })} className="tap flex items-center gap-0.5 text-[12px] font-medium text-iris">
                See all <ChevronRight size={13} />
              </button>
            </div>
            <div className="space-y-3">
              {liveCampaigns.map(c => (
                <button
                  key={c.id}
                  onClick={() => dispatch({ type: 'OPEN_CAMPAIGN', id: c.id })}
                  className="tap w-full p-4 rounded-2xl bg-paper border border-line text-left"
                >
                  <div className="flex items-center gap-3 mb-2">
                    <img src={c.posterAvatar} className="w-8 h-8 rounded-full object-cover" alt="" />
                    <div>
                      <div className="text-[12px] font-semibold">{c.posterName}</div>
                      <div className="text-[10px] font-mono uppercase text-obsidian/50">{c.discipline}</div>
                    </div>
                    <div className="ml-auto text-[11px] font-mono text-obsidian/50">{c.postedAgo}</div>
                  </div>
                  <p className="text-[13px] leading-snug line-clamp-2">{c.title}</p>
                  <div className="flex items-center gap-3 mt-2 text-[11px] text-obsidian/60">
                    <span>{inr(c.budgetMin)}–{inr(c.budgetMax)}</span>
                    <span>· {c.applicants} applicants</span>
                    {c.city && <span>· {c.city}</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Next-Visit Verified Review Modal */}
      {reviewModalBooking && (
        <ReviewModal
          isOpen={Boolean(reviewModalBooking)}
          bookingId={String(reviewModalBooking.id)}
          creatorId={String(reviewModalBooking.creator_id || '')}
          creatorName={reviewModalBooking.creator?.name || reviewModalBooking.creator_name || 'Creator'}
          creatorAvatar={reviewModalBooking.creator?.avatar_url || reviewModalBooking.creator_avatar || ''}
          packageName={reviewModalBooking.service?.name || reviewModalBooking.pkg_name || ''}
          sessionDate={
            reviewModalBooking.session_date
              ? new Date(reviewModalBooking.session_date).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : undefined
          }
          onClose={() => setReviewModalBooking(null)}
          onSuccess={() => {
            if (reviewModalBooking) {
              setDismissedReviewBookingId(reviewModalBooking.id)
            }
            qc.invalidateQueries({ queryKey: ['bookings'] })
            setReviewModalBooking(null)
          }}
        />
      )}
    </div>
  )
}
