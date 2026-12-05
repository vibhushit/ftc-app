import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import * as creatorsApi from '@/lib/api/creators'
import * as favoritesApi from '@/lib/api/favorites'
import { apiClient } from '@/services/apiClient'
import type { CreatorProfileRow } from '@/lib/database.types'

const CREATOR_KEYS = {
  search:  (params: creatorsApi.CreatorSearchParams) => ['creators', 'search', params] as const,
  detail:  (id: string) => ['creators', id] as const,
  handle:  (h: string) => ['creators', 'handle', h] as const,
  avail:   (id: string, from: string, to: string) => ['creators', 'avail', id, from, to] as const,
  saved:   ['creators', 'saved'] as const,
  featured: ['creators', 'featured'] as const,
}

// ─── Home / Featured creators (cached) ───────────────────────────────────────
export function useHomeCreators(enabled = true) {
  return useQuery({
    queryKey:  CREATOR_KEYS.featured,
    queryFn:   () => apiClient.getCreators(),
    staleTime: 300_000,
    gcTime:    600_000,
    retry:     3,
    retryDelay: attempt => Math.min(attempt * 3000, 10000),
    enabled,
  })
}

// ─── Search / discover ────────────────────────────────────────────────────────
export function useCreatorSearch(params: creatorsApi.CreatorSearchParams = {}, enabled = true) {
  return useQuery({
    queryKey:  CREATOR_KEYS.search(params),
    queryFn:   () => creatorsApi.searchCreators(params),
    staleTime: 120_000,
    retry:     3,
    retryDelay: attempt => Math.min(attempt * 3000, 10000),
    enabled,
  })
}

export function useCreatorServices(creatorId: string | null) {
  return useQuery({
    queryKey:  ['services', creatorId],
    queryFn:   () => creatorsApi.getCreatorServices(creatorId!),
    enabled:   !!creatorId,
    staleTime: 120_000,
  })
}

// ─── Single creator by ID ─────────────────────────────────────────────────────
export function useCreator(id: string | null) {
  return useQuery({
    queryKey:  id ? CREATOR_KEYS.detail(id) : [],
    queryFn:   () => creatorsApi.getCreatorById(id!),
    enabled:   !!id,
    staleTime: 120_000,
  })
}

// ─── Single creator by handle ─────────────────────────────────────────────────
export function useCreatorByHandle(handle: string | null) {
  return useQuery({
    queryKey:  handle ? CREATOR_KEYS.handle(handle) : [],
    queryFn:   () => creatorsApi.getCreatorByHandle(handle!),
    enabled:   !!handle,
    staleTime: 300_000,
  })
}

// ─── Availability ─────────────────────────────────────────────────────────────
export function useCreatorAvailability(creatorId: string, fromDate: string, toDate: string) {
  return useQuery({
    queryKey: CREATOR_KEYS.avail(creatorId, fromDate, toDate),
    queryFn:  () => creatorsApi.getAvailability(creatorId, fromDate, toDate),
    staleTime: 60_000,
  })
}

export function useMonthAvailability(creatorId: string | null | undefined, monthStr: string, durationMinutes: number = 120) {
  return useQuery({
    queryKey: ['calendar', 'month-avail', creatorId, monthStr, durationMinutes],
    queryFn: () => apiClient.getAvailability(creatorId!, monthStr, durationMinutes),
    enabled: !!creatorId,
    staleTime: 5 * 60_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchInterval: false,
  })
}

// ─── Onboarding mutations ─────────────────────────────────────────────────────
export function useUpsertCreatorProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: creatorsApi.upsertCreatorProfile,
    onSuccess: (data) => {
      qc.setQueryData(CREATOR_KEYS.detail(data.id), data)
    },
  })
}

export function usePublishCreatorProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => creatorsApi.publishCreatorProfile(id),
    onSuccess: (data) => {
      qc.setQueryData(CREATOR_KEYS.detail(data.id), data)
    },
  })
}

export function useSetAvailability() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ creatorId, date, block }: { creatorId: string; date: string; block: boolean }) =>
      block ? creatorsApi.blockDay(creatorId, date) : creatorsApi.unblockDay(creatorId, date),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['creators', 'avail'] })
    },
  })
}

// ─── Portfolio mutations ──────────────────────────────────────────────────────
export function useAddPortfolioUrl() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ creatorId, url }: { creatorId: string; url: string }) =>
      creatorsApi.addPortfolioUrl(creatorId, url),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: CREATOR_KEYS.detail(vars.creatorId) })
    },
  })
}

export function useRemovePortfolioUrl() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ creatorId, url }: { creatorId: string; url: string }) =>
      creatorsApi.removePortfolioUrl(creatorId, url),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: CREATOR_KEYS.detail(vars.creatorId) })
    },
  })
}

// ─── Favorites ────────────────────────────────────────────────────────────────
export function useSavedCreators(enabled = true) {
  return useQuery({
    queryKey: CREATOR_KEYS.saved,
    queryFn:  favoritesApi.getMyFavorites,
    staleTime: 60_000,
    enabled,
  })
}

export function useToggleFavorite() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (creatorId: string) => favoritesApi.toggleFavorite(creatorId),
    onMutate: async (creatorId: string) => {
      await qc.cancelQueries({ queryKey: CREATOR_KEYS.saved })
      const previous = qc.getQueryData<favoritesApi.SavedCreatorItem[]>(CREATOR_KEYS.saved)
      qc.setQueryData<favoritesApi.SavedCreatorItem[]>(CREATOR_KEYS.saved, (old = []) => {
        const exists = old.some((item) => item.creator_id === creatorId)
        if (exists) {
          return old.filter((item) => item.creator_id !== creatorId)
        }
        return [
          {
            creator_id: creatorId,
            created_at: new Date().toISOString(),
            id: creatorId,
            handle: '',
            name: 'Creator',
            avatar_url: null,
            discipline: 'Creator',
            sub_skills: [],
            city: '',
            area: '',
            starting_at: 0,
            avg_rating: 5.0,
            review_count: 0,
            portfolio_urls: [],
            verification: 'phone',
            verified: false,
            tagline: '',
            travel_mode: 'both',
            available_today: false,
          },
          ...old,
        ]
      })
      return { previous }
    },
    onError: (_err, _creatorId, context) => {
      if (context?.previous !== undefined) {
        qc.setQueryData(CREATOR_KEYS.saved, context.previous)
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: CREATOR_KEYS.saved })
    },
  })
}

// ─── Onboard step helper ──────────────────────────────────────────────────────
export function useSetOnboardStep() {
  return useMutation({
    mutationFn: ({ id, step }: { id: string; step: CreatorProfileRow['onboard_step'] }) =>
      creatorsApi.setOnboardStep(id, step),
  })
}

// ─── Verified Creator Reviews ────────────────────────────────────────────────
export function useCreatorReviews(creatorId: string | null) {
  return useQuery({
    queryKey: ['reviews', 'creator', creatorId],
    queryFn: () => apiClient.getCreatorReviews(creatorId!),
    enabled: !!creatorId,
    staleTime: 60_000,
  })
}
