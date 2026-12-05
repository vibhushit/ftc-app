import { useEffect } from 'react'
import { useShallow } from 'zustand/shallow'
import { useAppStore } from '@/store/appStore'
import { AuthProvider } from '@/components/AuthProvider'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { EnvironmentSwitcher } from '@/components/ui/EnvironmentSwitcher'
import { NetworkStatusBanner } from '@/components/ui/NetworkStatusBanner'
import { BackendWarmupOverlay } from '@/components/ui/BackendWarmupOverlay'
import { BottomNav } from '@/components/ui/BottomNav'
import { SideNav } from '@/components/ui/SideNav'
import { WelcomeScreen } from '@/screens/WelcomeScreen'
import { PhoneScreen, LoginScreen, SignUpScreen, OtpScreen, RoleScreen, ClientOnboardScreen, MagicLinkSentScreen, ForgotPasswordScreen, ResetPasswordScreen } from '@/screens/AuthScreens'
import { HomeScreen } from '@/screens/HomeScreen'
import { DiscoverScreen } from '@/screens/DiscoverScreen'
import { CreatorDetailScreen } from '@/screens/CreatorDetailScreen'
import { BookingScreen, ConfirmedScreen, BookingsScreen, BookingDetailScreen } from '@/screens/BookingScreens'
import { CreatorOnboard1, CreatorOnboard2, CreatorOnboardPackages, CreatorOnboard3, CreatorOnboard4, CreatorOnboard5, CreatorOnboardReview } from '@/screens/OnboardingScreens'
import { ChatScreen } from '@/screens/ChatScreen'
import { SafetyScreen, LegalScreen, CompareScreen, ReviewsScreen, WalletScreen, ReferralScreen, OnboardKycScreen } from '@/screens/MiscScreens'
import { SettingsScreen, LinkBioScreen, CalendarScreen, PayoutsScreen, PayoutSetupScreen } from '@/screens/SettingsScreens'
import { SponsorshipsScreen, SponsorshipDetailScreen, DealScreen, SponsorComposeScreen } from '@/screens/SponsorshipScreens'
import {
  InboxScreen,
  MeScreen,
  FiltersScreen,
} from '@/screens/StubScreens'
import { SavedScreen } from '@/screens/SavedScreen'
import { NotificationsScreen } from '@/screens/NotificationsScreen'
import { useNotificationsRealtime } from '@/hooks/useNotifications'
import { cn } from '@/utils'
import { PUBLIC_SCREENS, NO_SHELL_SCREENS } from '@/types'
import type { Tab, Screen } from '@/types'
import { useToast } from '@/components/ui/ToastNotification'
import type { ApiErrorEvent } from '@/services/apiClient'

const TAB_SCREENS: Screen[] = ['home', 'discover', 'inbox', 'me']
const WIDE_SCREENS: Screen[] = ['home', 'discover', 'inbox', 'me', 'saved', 'notifications', 'campaigns', 'creator', 'booking', 'confirmed', 'bookingDetail', 'campaignDetail', 'bookings', 'compare', 'chat', 'calendar']

export function App() {
  const { screen, activeTab, isAuthed, isAuthLoading, isCreator, supabaseUserId, dispatch } = useAppStore(useShallow(s => ({
    screen: s.screen,
    activeTab: s.activeTab,
    isAuthed: s.isAuthed,
    isAuthLoading: s.isAuthLoading,
    isCreator: s.isCreator,
    supabaseUserId: s.supabaseUserId,
    dispatch: s.dispatch,
  })))

  useNotificationsRealtime(isAuthed ? supabaseUserId : null)

  const { showError } = useToast()
  const isPublicScreen = PUBLIC_SCREENS.includes(screen)

  // ─── Global Live API Error Listener ──────────────────────────────────────
  useEffect(() => {
    const handleApiError = (e: Event) => {
      const customEvent = e as CustomEvent<ApiErrorEvent>
      const detail = customEvent.detail
      if (detail?.message) {
        showError(detail.message, {
          title: detail.status ? `Request Error (${detail.status})` : 'Network Error',
        })
      }
    }

    window.addEventListener('ftc_api_error', handleApiError)
    return () => window.removeEventListener('ftc_api_error', handleApiError)
  }, [showError])

  // ─── Route Guard: If unauthenticated visitor tries to access protected screens ───
  useEffect(() => {
    if (!isAuthLoading && !isAuthed && !isPublicScreen) {
      dispatch({ type: 'GO', screen: 'login' })
    }
  }, [isAuthLoading, isAuthed, isPublicScreen, dispatch])

  // ─── Browser History Sync (Back / Forward Button & Swipe Support) ───
  useEffect(() => {
    const handlePopState = () => {
      const rawPath = typeof window !== 'undefined' ? window.location.pathname : ''
      const rawHash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : ''

      // 1. Direct check for /profile/:username
      if (rawPath.startsWith('/profile/') || rawPath === '/profile') {
        const rawHandle = rawPath.slice('/profile'.length).replace(/^\/+/, '').trim()
        if (!rawHandle || rawHandle.includes('@') || !/^[a-zA-Z0-9._]{3,30}$/.test(rawHandle)) {
          dispatch({
            type: 'POP_STATE',
            screen: 'creator',
            selectedCreatorId: '__not_found__',
          })
          return
        }
        dispatch({
          type: 'POP_STATE',
          screen: 'creator',
          selectedCreatorId: rawHandle.toLowerCase(),
        })
        return
      }

      const params = new URLSearchParams(rawHash)
      const creatorId = params.get('creator')
      const screenParam = params.get('screen') as Screen | null

      if (creatorId) {
        const cleanCreator = creatorId.trim()
        if (cleanCreator.includes('@')) {
          dispatch({
            type: 'POP_STATE',
            screen: 'creator',
            selectedCreatorId: '__not_found__',
          })
          return
        }
        dispatch({
          type: 'POP_STATE',
          screen: 'creator',
          selectedCreatorId: cleanCreator.toLowerCase(),
        })
        return
      }

      if (screenParam) {
        const validTabs: Tab[] = ['home', 'discover', 'inbox', 'me']
        const matchingTab = validTabs.find(t => t === screenParam)
        dispatch({
          type: 'POP_STATE',
          screen: screenParam,
          activeTab: matchingTab,
        })
        return
      }

      // Hash and path are empty/root -> restore home
      dispatch({
        type: 'POP_STATE',
        screen: 'home',
        activeTab: 'home',
      })
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [dispatch])

  const showBottomNav = (TAB_SCREENS.includes(screen) || (isAuthed && isCreator && screen === 'calendar')) && !NO_SHELL_SCREENS.includes(screen)
  const showSideNav = !NO_SHELL_SCREENS.includes(screen)
  const isWide = WIDE_SCREENS.includes(screen)

  const renderScreen = () => {
    // While checking initial session, hold cleanly without flashing welcome screen
    if (isAuthLoading && !isPublicScreen) {
      return (
        <div className="flex-1 flex items-center justify-center bg-paper">
          <div className="w-7 h-7 rounded-full border-2 border-obsidian/10 border-t-obsidian animate-spin" />
        </div>
      )
    }

    // Strict Guard: If not authenticated and attempting to view internal screen, render LoginScreen
    if (!isAuthed && !isPublicScreen) {
      return <LoginScreen />
    }

    switch (screen) {
      case 'welcome':             return <WelcomeScreen />
      case 'signup':              return <SignUpScreen />
      case 'login':               return <LoginScreen />
      case 'phone':               return <PhoneScreen />
      case 'otp':                 return <OtpScreen />
      case 'magicLinkSent':       return <MagicLinkSentScreen />
      case 'forgotPassword':      return <ForgotPasswordScreen />
      case 'resetPassword':       return <ResetPasswordScreen />
      case 'role':                return <RoleScreen />
      case 'clientOnboard':       return <ClientOnboardScreen />
      case 'home':                return <HomeScreen />
      case 'discover':            return <DiscoverScreen />
      case 'inbox':               return <InboxScreen />
      case 'me':                  return <MeScreen />
      case 'creator':             return <CreatorDetailScreen />
      case 'booking':             return <BookingScreen />
      case 'confirmed':           return <ConfirmedScreen />
      case 'bookings':            return <BookingsScreen />
      case 'bookingDetail':       return <BookingDetailScreen />
      case 'chat':                return <ChatScreen />
      case 'campaigns':           return <SponsorshipsScreen />
      case 'campaignDetail':      return <SponsorshipDetailScreen />
      case 'deal':                return <DealScreen />
      case 'campaignCompose':     return <SponsorComposeScreen />
      case 'filters':             return <FiltersScreen />
      case 'notifications':       return <NotificationsScreen />
      case 'saved':               return <SavedScreen />
      case 'reviews':             return <ReviewsScreen />
      case 'safety':              return <SafetyScreen />
      case 'legal':               return <LegalScreen />
      case 'compare':             return <CompareScreen />
      case 'settings':            return <SettingsScreen />
      case 'linkbio':             return <LinkBioScreen />
      case 'calendar':            return <CalendarScreen />
      case 'payouts':             return <PayoutsScreen />
      case 'payoutSetup':         return <PayoutSetupScreen />
      case 'wallet':              return <WalletScreen />
      case 'referral':            return <ReferralScreen />
      case 'onboardKyc':          return <OnboardKycScreen />
      case 'creatorOnboard1':     return <CreatorOnboard1 />
      case 'creatorOnboard2':     return <CreatorOnboard2 />
      case 'creatorOnboardPackages': return <CreatorOnboardPackages />
      case 'creatorOnboard3':     return <CreatorOnboard3 />
      case 'creatorOnboard4':     return <CreatorOnboard4 />
      case 'creatorOnboard5':     return <CreatorOnboard5 />
      case 'creatorOnboardReview':return <CreatorOnboardReview />
      default: return (
        <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
          <div className="text-4xl mb-4">🚧</div>
          <div className="font-display text-xl">Screen: <code className="text-iris">{screen}</code></div>
          <p className="text-[13px] text-obsidian/50 mt-1">This screen is coming soon.</p>
          <button
            onClick={() => dispatch({ type: 'BACK' })}
            className="tap mt-4 px-5 py-3 rounded-2xl bg-obsidian text-paper text-[14px] font-semibold"
          >
            ← Back
          </button>
        </div>
      )
    }
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <NetworkStatusBanner />
        <EnvironmentSwitcher />
        <BackendWarmupOverlay />
        <div className="app-shell">
          {showSideNav && (
            <SideNav
              active={activeTab as Tab}
              onNav={(tab) => dispatch({ type: 'GO_TAB', tab })}
            />
          )}
          <div className={cn('app-main', isWide && 'app-main--wide')}>
            <main className="flex-1 flex flex-col min-h-0 min-w-0 relative">
              {renderScreen()}
            </main>
            {showBottomNav && (
              <BottomNav
                active={activeTab as Tab}
                onNav={(tab) => dispatch({ type: 'GO_TAB', tab })}
              />
            )}
          </div>
        </div>
      </AuthProvider>
    </ErrorBoundary>
  )
}
