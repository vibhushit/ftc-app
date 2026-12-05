import { create } from 'zustand'
import type { AppState, AppAction, Filters, Screen, Tab } from '@/types'
import { DEFAULT_FILTERS } from '@/data/constants'

const TAB_SCREENS: Record<Tab, Screen> = {
  home: 'home',
  discover: 'discover',
  inbox: 'inbox',
  me: 'me',
}

const DEFAULT_STATE: AppState = {
  screen: 'home',
  prevScreen: null,
  isAuthed: false,
  isAuthLoading: true,
  isCreator: false,
  user: { name: '', city: '', locality: '', email: '', phone: '', handle: '', trustScore: 0 },
  selectedCreatorId: null,
  selectedClient: null,
  bookingDraft: null,
  lastBooking: null,
  viewBooking: null,
  userLoc: null,
  locPerm: 'prompt',
  selectedCampaignId: null,
  compareIds: [],
  filters: DEFAULT_FILTERS,
  viewMode: 'list',
  onboard: {
    name: '', displayName: '', city: '', area: '', bio: '',
    discipline: '', subSkills: [], yearsExp: 3, startingPrice: 8000,
    portfolio: [], idVerified: false, socialProof: false,
  },
  activeTab: 'home',
  drillIntoTab: false,
  sponsorRole: 'creator',
  selectedDealId: null,
  campaigns: [],
  deals: [],
  crmTab: 'requested',
  creatorBookings: [],
  quotes: [],
  reviews: [],
  creatorAvailability: {},
  pendingPhone: null,
  supabaseUserId: null,
  hasCreatorProfile: false,
  onboardOrigin: 'role',
}

function reduce(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'GO':
      return {
        ...state,
        prevScreen: action.prevScreen ?? (state.screen === action.screen ? state.prevScreen : state.screen),
        screen: action.screen,
      }
    case 'GO_TAB':
      return { ...state, prevScreen: state.screen, screen: TAB_SCREENS[action.tab], activeTab: action.tab, drillIntoTab: !!action.viaMenu }
    case 'BACK':
      if (state.screen === 'creatorOnboardReview') {
        return { ...state, screen: 'me', activeTab: 'me', prevScreen: null, drillIntoTab: false }
      }
      {
        const fallback = TAB_SCREENS[state.activeTab] || 'home'
        const prev = (state.prevScreen === 'confirmed' || state.prevScreen === 'booking')
          ? (state.screen === 'bookingDetail' ? 'bookings' : fallback)
          : (state.prevScreen ?? fallback)
        return { ...state, screen: prev, prevScreen: null, drillIntoTab: false }
      }
    case 'OPEN_CREATOR':
      return {
        ...state,
        prevScreen: action.prevScreen ?? (state.screen === 'creator' ? state.prevScreen : state.screen),
        screen: 'creator',
        selectedCreatorId: action.id,
        selectedClient: null,
      }
    case 'START_BOOKING':
      return { ...state, prevScreen: state.screen, screen: 'booking', selectedCreatorId: action.draft.creatorId, bookingDraft: action.draft }
    case 'CONFIRM_BOOKING':
      return { ...state, prevScreen: state.screen, screen: 'confirmed', lastBooking: action.booking }
    case 'OPEN_BOOKING':
      return {
        ...state,
        prevScreen: action.prevScreen ?? (state.screen === 'bookingDetail' ? state.prevScreen : state.screen),
        screen: 'bookingDetail',
        viewBooking: action.booking,
      }
    case 'SET_LOCATION':
      return { ...state, userLoc: action.coords, locPerm: 'granted' }
    case 'DENY_LOCATION':
      return { ...state, locPerm: 'denied' }
    case 'OPEN_CLIENT_CHAT':
      return { ...state, prevScreen: state.screen, screen: 'chat', activeTab: 'inbox', selectedClient: action.client }
    case 'OPEN_CAMPAIGN':
      return { ...state, prevScreen: state.screen, screen: 'campaignDetail', selectedCampaignId: action.id }
    case 'TOGGLE_COMPARE': {
      const has = state.compareIds.includes(action.id)
      const next = has ? state.compareIds.filter(x => x !== action.id) : state.compareIds.length < 3 ? [...state.compareIds, action.id] : state.compareIds
      return { ...state, compareIds: next }
    }
    case 'SET_FILTER':
      return { ...state, filters: { ...state.filters, ...action.patch } }
    case 'APPLY_FILTERS':
      return { ...state, filters: action.filters, screen: 'discover', prevScreen: state.screen }
    case 'RESET_FILTERS':
      return { ...state, filters: DEFAULT_FILTERS }
    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.mode }
    case 'SET_ONBOARD': {
      const nextOnboard = { ...state.onboard, ...action.patch }
      if (typeof window !== 'undefined' && state.supabaseUserId) {
        try {
          localStorage.setItem(`ftc_creator_draft_${state.supabaseUserId}`, JSON.stringify(nextOnboard))
        } catch {}
      }
      return { ...state, onboard: nextOnboard }
    }
    case 'START_CREATOR_ONBOARD':
      return { ...state, prevScreen: state.screen, screen: 'creatorOnboard1', onboardOrigin: action.origin }
    case 'COMPLETE_AUTH': {
      const isInitialAuthScreen = ['welcome', 'signup', 'login', 'phone', 'otp', 'magicLinkSent', 'forgotPassword', 'resetPassword', 'clientOnboard'].includes(state.screen)
      let targetScreen = isInitialAuthScreen ? 'home' : (state.screen || 'home')
      let targetTab = TAB_SCREENS[state.activeTab] ? state.activeTab : 'home'
      let activeDraft = state.bookingDraft
      let activeCreatorId = state.selectedCreatorId

      // Restore any booking draft persisted across the authentication boundary
      if (typeof window !== 'undefined') {
        try {
          const rawPending = localStorage.getItem('ftc_pending_booking_draft')
          if (rawPending) {
            const parsed = JSON.parse(rawPending)
            if (parsed && parsed.creatorId) {
              activeDraft = parsed
              activeCreatorId = parsed.creatorId
              targetScreen = 'booking'
              localStorage.removeItem('ftc_pending_booking_draft')
            }
          }
        } catch {}
      }

      // If state already holds a booking draft while finishing auth, navigate directly to booking
      if (activeDraft && activeDraft.creatorId && (isInitialAuthScreen || targetScreen === 'home')) {
        targetScreen = 'booking'
        activeCreatorId = activeDraft.creatorId
      }

      // Determine active role based on user preference or profile
      let resolvedIsCreator = action.isCreator ?? state.isCreator
      if (typeof window !== 'undefined' && state.supabaseUserId) {
        const savedViewMode = localStorage.getItem(`ftc_view_mode_${state.supabaseUserId}`)
        if (savedViewMode === 'client') {
          resolvedIsCreator = false
        } else if (savedViewMode === 'creator' && (action.isCreator || state.hasCreatorProfile)) {
          resolvedIsCreator = true
        }
      }

      // If completing a client booking checkout, enforce consumer view
      if (activeDraft) {
        resolvedIsCreator = false
      }

      return {
        ...state,
        isAuthed: true,
        isAuthLoading: false,
        isCreator: resolvedIsCreator,
        hasCreatorProfile: action.hasCreatorProfile !== undefined
          ? action.hasCreatorProfile
          : (action.isCreator ? true : state.hasCreatorProfile),
        user: {
          ...state.user,
          name:   action.name   ?? state.user.name,
          city:   action.city   ?? state.user.city,
          email:  action.email  ?? state.user.email,
          phone:  action.phone  ?? state.user.phone,
          handle: action.handle !== undefined ? action.handle : state.user.handle,
        },
        screen: targetScreen,
        activeTab: targetTab,
        bookingDraft: activeDraft,
        selectedCreatorId: activeCreatorId,
      }
    }
    case 'MARK_CREATOR':
      if (typeof window !== 'undefined' && state.supabaseUserId) {
        try {
          localStorage.setItem(`ftc_view_mode_${state.supabaseUserId}`, 'creator')
        } catch {}
      }
      return { ...state, isCreator: true, hasCreatorProfile: true }
    case 'SET_SPONSOR_ROLE':
      return { ...state, sponsorRole: action.role }
    case 'ADD_CAMPAIGN':
      return { ...state, campaigns: [action.campaign, ...state.campaigns], screen: 'campaigns', activeTab: 'home', prevScreen: null }
    case 'APPLY_SPONSORSHIP':
      return { ...state, deals: [action.deal, ...state.deals], prevScreen: 'campaigns', screen: 'deal', selectedDealId: action.deal.id }
    case 'OPEN_DEAL':
      return { ...state, prevScreen: state.screen, screen: 'deal', selectedDealId: action.id }
    case 'UPDATE_DEAL':
      return { ...state, deals: state.deals.map(d => d.id === action.id ? { ...d, ...action.patch } : d) }
    case 'SET_ROLE':
      if (action.isCreator && !state.hasCreatorProfile) {
        // Not a registered creator yet -> route to Onboarding
        return { ...state, prevScreen: state.screen, screen: 'creatorOnboard1', onboardOrigin: 'me' }
      }
      // Persist active view mode per user so tab switches / window focus do not reset it
      if (typeof window !== 'undefined' && state.supabaseUserId) {
        try {
          localStorage.setItem(`ftc_view_mode_${state.supabaseUserId}`, action.isCreator ? 'creator' : 'client')
        } catch {}
      }
      return { ...state, isCreator: action.isCreator }
    case 'SET_CRM_TAB':
      return { ...state, crmTab: action.tab }
    case 'UPDATE_USER':
      return { ...state, user: { ...state.user, ...action.patch } }
    case 'SEND_QUOTE':
      return { ...state, quotes: [...state.quotes, action.quote] }
    case 'QUOTE_ACTION':
      return { ...state, quotes: state.quotes.map(q => q.id === action.id ? { ...q, status: action.status } : q) }
    case 'UPDATE_CREATOR_BOOKING':
      return { ...state, creatorBookings: state.creatorBookings.map(b => b.id === action.id ? { ...b, ...action.patch } : b) }
    case 'ADD_REVIEW':
      return { ...state, reviews: [action.review, ...state.reviews] }
    case 'SET_AVAILABILITY':
      return { ...state, creatorAvailability: { ...state.creatorAvailability, [action.day]: action.value } }
    case 'CLEAR_COMPARE':
      return { ...state, compareIds: [] }
    case 'RESET':
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('ftc_saved_session')
          if (state.supabaseUserId) {
            localStorage.removeItem(`ftc_creator_draft_${state.supabaseUserId}`)
            localStorage.removeItem(`ftc_view_mode_${state.supabaseUserId}`)
          }
        } catch {}
      }
      return { ...DEFAULT_STATE, isAuthLoading: false }
    case 'AUTH_READY':
      return { ...state, isAuthLoading: false }
    case 'SET_PENDING_PHONE':
      return { ...state, pendingPhone: action.phone }
    case 'SYNC_AUTH_USER': {
      const hasCap = action.hasCreatorProfile ?? action.isCreator ?? state.hasCreatorProfile
      let activeIsCreator = state.isCreator

      if (typeof window !== 'undefined' && action.userId) {
        const savedViewMode = localStorage.getItem(`ftc_view_mode_${action.userId}`)
        if (savedViewMode === 'client') {
          activeIsCreator = false
        } else if (savedViewMode === 'creator' && hasCap) {
          activeIsCreator = true
        } else if (!savedViewMode) {
          // Default: if has creator capability, creator view; else client
          activeIsCreator = Boolean(hasCap)
        }
      } else if (action.isCreator !== undefined) {
        activeIsCreator = action.isCreator
      }

      return {
        ...state,
        isAuthed: true,
        isAuthLoading: false,
        supabaseUserId: action.userId,
        isCreator: activeIsCreator,
        hasCreatorProfile: hasCap,
        user: {
          ...state.user,
          name:   action.name   || state.user.name,
          phone:  action.phone  || state.user.phone,
          email:  action.email  || state.user.email,
          handle: action.handle !== undefined ? action.handle : state.user.handle,
        },
      }
    }
    case 'POP_STATE':
      return {
        ...state,
        prevScreen: state.screen,
        screen: action.screen,
        activeTab: action.activeTab ?? state.activeTab,
        selectedCreatorId: action.selectedCreatorId !== undefined ? action.selectedCreatorId : state.selectedCreatorId,
      }
    default:
      return state
  }
}

function parseInitialHash(defaultState: AppState): AppState {
  if (typeof window === 'undefined') return defaultState

  let baseState = defaultState
  try {
    const rawPending = localStorage.getItem('ftc_pending_booking_draft')
    if (rawPending) {
      const parsed = JSON.parse(rawPending)
      if (parsed && parsed.creatorId) {
        baseState = {
          ...defaultState,
          bookingDraft: parsed,
          selectedCreatorId: parsed.creatorId,
        }
      }
    }
  } catch {}

  // 1. Auth Tokens in URL (PKCE code or Hash access_token) take highest precedence
  const rawHash = typeof window !== 'undefined' ? window.location.hash : ''
  const rawSearch = typeof window !== 'undefined' ? window.location.search : ''
  const isAuthTokenUrl = rawHash.includes('type=recovery') ||
    rawHash.includes('type=signup') ||
    rawHash.includes('type=magiclink') ||
    rawHash.includes('type=invite') ||
    rawHash.includes('access_token=') ||
    rawSearch.includes('code=')

  if (isAuthTokenUrl) {
    return {
      ...baseState,
      screen: 'resetPassword',
      isAuthed: false,
    }
  }

  // 2. Direct Pathname Check for /profile/:username (Canonical Profile URLs)
  const pathname = typeof window !== 'undefined' ? window.location.pathname : ''
  if (pathname.startsWith('/profile/') || pathname === '/profile') {
    const rawHandle = pathname.slice('/profile'.length).replace(/^\/+/, '').trim()
    // Strict 404 rule: Any handle containing '@' or failing alphanumeric/dot/underscore regex is marked not found
    if (!rawHandle || rawHandle.includes('@') || !/^[a-zA-Z0-9._]{3,30}$/.test(rawHandle)) {
      return {
        ...baseState,
        screen: 'creator',
        selectedCreatorId: '__not_found__',
      }
    }
    return {
      ...baseState,
      screen: 'creator',
      selectedCreatorId: rawHandle.toLowerCase(),
    }
  }

  // 3. URL hash fallback for internal navigation
  const hash = rawHash.replace(/^#/, '')
  if (!hash) return baseState

  const params = new URLSearchParams(hash)
  const creator = params.get('creator')
  const screen = params.get('screen') as Screen | null

  if (screen === 'welcome') {
    return { ...baseState, screen: 'welcome', isAuthed: false }
  }

  if (creator) {
    const cleanCreator = creator.trim()
    if (cleanCreator.includes('@')) {
      return {
        ...baseState,
        screen: 'creator',
        selectedCreatorId: '__not_found__',
      }
    }
    return {
      ...baseState,
      screen: 'creator',
      selectedCreatorId: cleanCreator.toLowerCase(),
    }
  }

  if (screen) {
    const validTabs: Tab[] = ['home', 'discover', 'inbox', 'me']
    const matchingTab = validTabs.find(t => t === screen)
    return {
      ...baseState,
      screen,
      activeTab: matchingTab ?? baseState.activeTab,
    }
  }

  return baseState
}

function syncUrlHash(state: AppState, isPopState = false) {
  if (typeof window === 'undefined') return

  const rawHash = window.location.hash
  const rawSearch = window.location.search
  const hasPendingAuthTokens = rawHash.includes('access_token=') ||
    rawHash.includes('type=recovery') ||
    rawHash.includes('type=signup') ||
    rawHash.includes('type=magiclink') ||
    rawSearch.includes('code=')

  // NEVER overwrite URL while auth tokens or recovery hashes are pending processing
  if (hasPendingAuthTokens && state.screen === 'resetPassword') {
    return
  }

  let nextPath = window.location.pathname
  let nextHash = ''

  if (state.screen === 'creator') {
    if (state.selectedCreatorId && state.selectedCreatorId !== '__not_found__') {
      const clean = state.selectedCreatorId.replace(/^@+/, '').toLowerCase()
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)
      if (!isUuid) {
        nextPath = `/profile/${clean}`
        nextHash = ''
      } else {
        if (state.supabaseUserId === clean && state.user?.handle) {
          nextPath = `/profile/${state.user.handle.replace(/^@+/, '').toLowerCase()}`
          nextHash = ''
        } else {
          nextHash = `creator=${clean}`
        }
      }
    }
  } else if (state.screen && state.screen !== 'welcome' && state.screen !== 'home') {
    nextHash = `screen=${state.screen}`
    if (nextPath.startsWith('/profile')) {
      nextPath = '/'
    }
  } else {
    // Home or Welcome
    nextHash = ''
    if (nextPath.startsWith('/profile')) {
      nextPath = '/'
    }
  }

  const currentPath = window.location.pathname
  const currentHash = window.location.hash.replace(/^#/, '')

  const pathChanged = currentPath !== nextPath
  const hashChanged = currentHash !== nextHash

  if (pathChanged || hashChanged) {
    const targetUrl = nextPath + (nextHash ? `#${nextHash}` : '') + (window.location.search || '')
    if (!isPopState) {
      // Push history state so browser Back/Forward buttons navigate seamlessly inside the app
      window.history.pushState(
        { screen: state.screen, activeTab: state.activeTab, selectedCreatorId: state.selectedCreatorId },
        '',
        targetUrl
      )
    } else if (pathChanged) {
      // Silent canonicalization of address bar without pushing duplicate history entries
      window.history.replaceState(
        { screen: state.screen, activeTab: state.activeTab, selectedCreatorId: state.selectedCreatorId },
        '',
        targetUrl
      )
    }
  }


}

const INITIAL_STATE = parseInitialHash(DEFAULT_STATE)

interface AppStore extends AppState {
  dispatch: (action: AppAction) => void
  setFilter: (patch: Partial<Filters>) => void
  go: (screen: Screen) => void
  back: () => void
}

export const useAppStore = create<AppStore>((set) => ({
  ...INITIAL_STATE,
  dispatch: (action) => set(state => {
    const next = reduce(state, action)
    syncUrlHash(next, action.type === 'POP_STATE' || action.type === 'SET_FILTER')
    return next
  }),
  setFilter: (patch) => set(state => {
    const next = { ...state, filters: { ...state.filters, ...patch } }
    syncUrlHash(next, true)
    return next
  }),
  go: (screen) => set(state => {
    const next = { ...state, prevScreen: state.screen, screen }
    syncUrlHash(next, false)
    return next
  }),
  back: () => set(state => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back()
      return state
    }
    const next = { ...state, screen: state.prevScreen ?? TAB_SCREENS[state.activeTab], prevScreen: null }
    syncUrlHash(next, false)
    return next
  }),
}))

