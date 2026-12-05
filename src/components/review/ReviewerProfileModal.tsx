import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { X, MapPin, Calendar, BadgeCheck, ShieldCheck } from 'lucide-react'
import type { Review } from '@/types/bindings'

export interface ReviewerProfileModalProps {
  review: Review | null
  onClose: () => void
}

function formatMemberSince(isoDate?: string | null): string | null {
  if (!isoDate) return null
  try {
    const d = new Date(isoDate)
    if (isNaN(d.getTime())) return null
    return d.toLocaleDateString('en-IN', {
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return null
  }
}

export function ReviewerProfileModal({ review, onClose }: ReviewerProfileModalProps) {
  useEffect(() => {
    if (!review) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [review, onClose])

  const memberSince = formatMemberSince(review?.client_joined_at)

  return (
    <AnimatePresence>
      {review && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 select-none"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reviewer-profile-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-obsidian/50 backdrop-blur-xs"
            onClick={onClose}
          />

          {/* Sheet / Popover Card */}
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="relative w-full sm:max-w-sm bg-paper rounded-t-3xl sm:rounded-3xl border border-line p-6 shadow-2xl z-10"
          >
            <button
              type="button"
              onClick={onClose}
              className="tap absolute top-4 right-4 w-8 h-8 rounded-full bg-cream/80 hover:bg-cream grid place-items-center text-obsidian/60 hover:text-obsidian transition-colors"
              aria-label="Close client profile"
            >
              <X size={15} />
            </button>

            <div className="flex items-center gap-3.5 pr-8">
              <div className="w-14 h-14 rounded-full overflow-hidden shrink-0 border border-line/70 bg-cream">
                {review.client_avatar ? (
                  <img
                    src={review.client_avatar}
                    alt={review.client_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full grid place-items-center font-display text-lg font-semibold text-obsidian/70">
                    {review.client_name.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <h3
                  id="reviewer-profile-title"
                  className="font-display text-xl tracking-tight text-obsidian truncate"
                >
                  {review.client_name}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[10px] font-mono uppercase tracking-wider font-semibold">
                    <ShieldCheck size={11} />
                    Verified Client
                  </span>
                  {review.client_is_verified && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-iris-tint text-iris text-[10px] font-mono uppercase tracking-wider font-semibold">
                      <BadgeCheck size={11} />
                      ID Verified
                    </span>
                  )}
                </div>
              </div>
            </div>

            {(review.client_city || memberSince) && (
              <div className="mt-5 pt-4 border-t border-line/70 space-y-2.5 text-[12.5px] text-obsidian/75">
                {review.client_city && (
                  <div className="flex items-center gap-2">
                    <MapPin size={14} className="text-obsidian/45 shrink-0" />
                    <span>Based in <strong className="font-medium text-obsidian">{review.client_city}</strong></span>
                  </div>
                )}
                {memberSince && (
                  <div className="flex items-center gap-2">
                    <Calendar size={14} className="text-obsidian/45 shrink-0" />
                    <span>Member since <strong className="font-medium text-obsidian">{memberSince}</strong></span>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 p-3 rounded-2xl bg-bone/70 border border-line/70 text-[11.5px] text-obsidian/60 leading-relaxed">
              This review was submitted after a completed, escrow-protected session on FTC.
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

