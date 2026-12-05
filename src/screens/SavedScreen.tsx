import { ArrowLeft, Heart, Loader2, Compass } from 'lucide-react'
import { useAppStore } from '@/store/appStore'
import { useSavedCreators, useToggleFavorite } from '@/hooks/useCreators'
import { CreatorCardLarge } from '@/components/creator/CreatorCardLarge'
import { CreatorCardRow } from '@/components/creator/CreatorCardRow'

export function SavedScreen() {
  const isAuthed = useAppStore(s => s.isAuthed)
  const dispatch = useAppStore(s => s.dispatch)
  const { data: savedCreators = [], isLoading, error, refetch } = useSavedCreators(isAuthed)
  const toggleFavorite = useToggleFavorite()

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
          <div>
            <h1 className="font-display text-2xl tracking-tight leading-none">Saved Creators</h1>
            {isAuthed && !isLoading && (
              <p className="text-[11px] font-mono text-obsidian/50 mt-1">
                {savedCreators.length} {savedCreators.length === 1 ? 'creator' : 'creators'} shortlisted
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      {!isAuthed ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-bone border border-line grid place-items-center mb-3 text-obsidian/40">
            <Heart size={22} />
          </div>
          <h2 className="font-display text-lg text-obsidian">Sign in to view your wishlist</h2>
          <p className="text-[12.5px] text-obsidian/55 max-w-xs mt-1 mb-5">
            Save your favourite photographers, filmmakers, and creators across devices.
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
          <span className="text-[12px] font-mono">Loading saved creators…</span>
        </div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p className="text-[13px] text-rose-700 mb-3">Could not load your saved creators.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="tap px-4 py-2 rounded-xl border border-line text-[12px] font-mono hover:bg-bone transition"
          >
            Try Again
          </button>
        </div>
      ) : savedCreators.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-bone border border-line grid place-items-center mb-3 text-obsidian/35">
            <Heart size={22} />
          </div>
          <h2 className="font-display text-lg text-obsidian">No saved creators yet</h2>
          <p className="text-[12.5px] text-obsidian/55 max-w-xs mt-1 mb-5 leading-relaxed">
            Tap the heart on any creator card or profile to shortlist them for your next project.
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TAB', tab: 'discover' })}
            className="tap px-5 py-2.5 rounded-full bg-obsidian text-paper text-[13px] font-medium inline-flex items-center gap-2 hover:bg-obsidian/90 transition"
          >
            <Compass size={15} />
            <span>Explore Creators</span>
          </button>
        </div>
      ) : (
        <div className="app-scroll flex-1 min-h-0">
          {/* Mobile list */}
          <div className="md:hidden pb-12">
            {savedCreators.map((c) => (
              <CreatorCardRow
                key={c.creator_id}
                c={c}
                isSaved
                onOpen={() => dispatch({ type: 'OPEN_CREATOR', id: c.handle || c.id })}
                onToggleSave={() => toggleFavorite.mutate(c.creator_id)}
              />
            ))}
          </div>

          {/* Tablet/Desktop grid */}
          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-w-6xl mx-auto px-5 py-5 pb-12">
            {savedCreators.map((c) => (
              <CreatorCardLarge
                key={c.creator_id}
                c={c}
                isSaved
                onOpen={() => dispatch({ type: 'OPEN_CREATOR', id: c.handle || c.id })}
                onToggleSave={() => toggleFavorite.mutate(c.creator_id)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

