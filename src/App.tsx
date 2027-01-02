import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  X,
  Home,
  Gamepad2,
  User as UserIcon,
  Sun,
  Moon,
  Search,
  Ticket,
  Repeat2,
  ShieldCheck,
  BarChart3,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { BetSlip } from './components/BetSlip';
import { LoadCodePopupSheet } from './components/LoadCodePopupSheet';
import { MyBetsView, type MyBetsTab } from './components/MyBetsView';
import { SportsbookView } from './components/SportsbookView';
import { LeagueBadge } from './components/TeamCrest';
import { apiFetch, cachedApiFetch, formatGhs, setAuthToken } from './lib/api';
import { STRIKEBET_LOGO_URL } from './lib/brand';
import type {
  AppView,
  BetRecord,
  League,
  PublicSettings,
  SlipSelection,
  UserProfile,
  Wallet,
} from './types';

const AccountView = lazy(() =>
  import('./components/AccountView').then((m) => ({ default: m.AccountView }))
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const CasinoGamesView = lazy(() =>
  import('./components/CasinoGamesView').then((m) => ({ default: m.CasinoGamesView }))
);
const EGamesDashboard = lazy(() =>
  import('./components/EGamesDashboard').then((m) => ({ default: m.EGamesDashboard }))
);
const PromotionsView = lazy(() =>
  import('./components/PromotionsView').then((m) => ({ default: m.PromotionsView }))
);
const RegisterPage = lazy(() =>
  import('./components/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const SubAdminConsole = lazy(() =>
  import('./components/SubAdminConsole').then((m) => ({ default: m.SubAdminConsole }))
);
const TicketDetailsModal = lazy(() =>
  import('./components/TicketDetailsModal').then((m) => ({ default: m.TicketDetailsModal }))
);
const VerifyBetModal = lazy(() =>
  import('./components/VerifyBetModal').then((m) => ({ default: m.VerifyBetModal }))
);
const WalletPaymentsView = lazy(() =>
  import('./components/WalletPaymentsView').then((m) => ({ default: m.WalletPaymentsView }))
);
const WinCelebrationModal = lazy(() =>
  import('./components/WinCelebrationModal').then((m) => ({ default: m.WinCelebrationModal }))
);

function ViewLoadingFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center py-12">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#E41827] border-t-transparent" />
    </div>
  );
}

function StrikeMark() {
  return (
    <img
      src={STRIKEBET_LOGO_URL}
      alt="STRIKEBET logo"
      className="h-7 w-7 shrink-0 rounded-md object-cover ring-1 ring-white/25 shadow-sm sm:h-8 sm:w-8 sm:rounded-lg"
    />
  );
}

function mergeBetLists(incoming: BetRecord[], existing: BetRecord[]): BetRecord[] {
  const byId = new Map<string, BetRecord>();
  for (const bet of existing) {
    if (bet?.id) byId.set(bet.id, bet);
  }
  for (const bet of incoming) {
    if (bet?.id) byId.set(bet.id, bet);
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('strikebet_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [view, setView] = useState<AppView>('HOME');
  const [selectedLeagueId, setSelectedLeagueId] = useState('');
  const [leagues, setLeagues] = useState<League[]>([]);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [slipSelections, setSlipSelections] = useState<SlipSelection[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [referralCode, setReferralCode] = useState('');
  const [pendingPaymentRef, setPendingPaymentRef] = useState<string | null>(null);
  const [paymentBanner, setPaymentBanner] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSlipOpen, setMobileSlipOpen] = useState(false);
  const [myBetsTab, setMyBetsTab] = useState<MyBetsTab>('OPEN');
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false);
  const [headerSearchQuery, setHeaderSearchQuery] = useState('');
  const [winQueue, setWinQueue] = useState<BetRecord[]>([]);
  const [celebratedDetailBet, setCelebratedDetailBet] = useState<BetRecord | null>(null);
  const [betsRefreshVersion, setBetsRefreshVersion] = useState(0);
  const [recentPlacedBets, setRecentPlacedBets] = useState<BetRecord[]>([]);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyInitialCode, setVerifyInitialCode] = useState('');
  const [codeHubTrigger, setCodeHubTrigger] = useState(0);
  const [loadCodePopupOpen, setLoadCodePopupOpen] = useState(false);
  const [requestedFixtureId, setRequestedFixtureId] = useState<string | null>(null);
  const [requestedFixtureSeq, setRequestedFixtureSeq] = useState(0);
  const walletMutationSeqRef = useRef(0);

  const openBetsCount = useMemo(
    () => recentPlacedBets.filter((b) => b.status === 'PENDING').length,
    [recentPlacedBets]
  );

  const applyServerWallet = useCallback(
    (
      nextWallet: Wallet | null | undefined,
      options?: { isMutation?: boolean; requestSeq?: number }
    ) => {
      if (!nextWallet) return;
      if (options?.isMutation) {
        walletMutationSeqRef.current += 1;
        setWallet(nextWallet);
        return;
      }
      if (
        options?.requestSeq !== undefined &&
        options.requestSeq !== walletMutationSeqRef.current
      ) {
        return;
      }
      setWallet((prev) => {
        if (!prev) return nextWallet;
        const prevTs = prev.updatedAt ? Date.parse(prev.updatedAt) : NaN;
        const nextTs = nextWallet.updatedAt ? Date.parse(nextWallet.updatedAt) : NaN;
        if (!Number.isNaN(prevTs) && !Number.isNaN(nextTs) && nextTs < prevTs) {
          return prev;
        }
        if (
          prev.availableBalance === nextWallet.availableBalance &&
          prev.totalWinnings === nextWallet.totalWinnings &&
          prev.totalDeposits === nextWallet.totalDeposits &&
          prev.totalWithdrawals === nextWallet.totalWithdrawals &&
          prev.updatedAt === nextWallet.updatedAt
        ) {
          return prev;
        }
        return nextWallet;
      });
    },
    []
  );

  const handleBetPlaced = useCallback(
    (bet: BetRecord, nextWallet: Wallet, allPlacedBets?: BetRecord[]) => {
      applyServerWallet(nextWallet, { isMutation: true });
      const incoming = (
        allPlacedBets && allPlacedBets.length > 0 ? allPlacedBets : bet?.id ? [bet] : []
      ).filter((item): item is BetRecord => Boolean(item?.id));
      if (incoming.length > 0) {
        setRecentPlacedBets((prev) => mergeBetLists(incoming, prev));
      }
      setBetsRefreshVersion((v) => v + 1);
    },
    [applyServerWallet]
  );

  const handleBetsLoadedFromServer = useCallback((serverBets: BetRecord[]) => {
    setRecentPlacedBets((prev) => {
      const serverIds = new Set(serverBets.map((b) => b.id));
      // Keep any very recently staked pending bet (within last 15s) in case of in-flight overlap
      const cutoff = Date.now() - 15_000;
      const freshLocalOnly = prev.filter(
        (b) => !serverIds.has(b.id) && b.status === 'PENDING' && Date.parse(b.createdAt) > cutoff
      );
      return mergeBetLists(serverBets, freshLocalOnly);
    });
  }, []);
  const openVerifyBet = useCallback((code = '') => {
    setVerifyInitialCode(code);
    setVerifyModalOpen(true);
    setMobileMenuOpen(false);
  }, []);
  const openBetSlipCodeHub = useCallback(() => {
    setCodeHubTrigger((n) => n + 1);
    setMobileMenuOpen(false);
    setLoadCodePopupOpen(true);
  }, []);
  const openFixtureMarketplace = useCallback((fixtureId: string) => {
    if (!fixtureId) return;
    setMobileSlipOpen(false);
    setLoadCodePopupOpen(false);
    setMobileMenuOpen(false);
    setView('HOME');
    setSelectedLeagueId('');
    setRequestedFixtureId(fixtureId);
    setRequestedFixtureSeq((n) => n + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);
  const authInitializedByActionRef = useRef(false);
  const celebratedIdsRef = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem('strikebet_celebrated_wins');
        const arr = raw ? (JSON.parse(raw) as string[]) : [];
        return new Set(Array.isArray(arr) ? arr : []);
      } catch {
        return new Set<string>();
      }
    })()
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('strikebet_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      setReferralCode(ref.toUpperCase());
    }
    if (window.location.pathname.startsWith('/register')) {
      setView('REGISTER');
    }
    const payRef = params.get('paymentRef');
    if (payRef) {
      setPendingPaymentRef(payRef);
      setPaymentBanner(`Payment return detected (${payRef}). Sign in to verify and credit your wallet.`);
    }

    const handlePopState = () => {
      if (window.location.pathname.startsWith('/register')) {
        setView('REGISTER');
      } else {
        setView((prev) => (prev === 'REGISTER' ? 'HOME' : prev));
      }
    };
    window.addEventListener('popstate', handlePopState);

    cachedApiFetch<{ leagues: League[]; settings: PublicSettings }>('/api/fixtures', 55_000)
      .then((res) => {
        setLeagues(res.leagues);
        setSettings(res.settings);
      })
      .catch(() => {});

    // Restore authenticated session from HttpOnly session cookie if present
    const authReqSeq = walletMutationSeqRef.current;
    apiFetch<{ token?: string; user: UserProfile; wallet: Wallet }>('/api/auth/me')
      .then((res) => {
        if (authInitializedByActionRef.current) return;
        if (res.token) setAuthToken(res.token);
        setUser(res.user);
        applyServerWallet(res.wallet, { requestSeq: authReqSeq });
      })
      .catch(() => {
        // Not signed in yet
      });

    return () => window.removeEventListener('popstate', handlePopState);
  }, [applyServerWallet]);

  useEffect(() => {
    if (!user || !pendingPaymentRef) return;
    const refToVerify = pendingPaymentRef;
    setPendingPaymentRef(null);
    apiFetch<{ message: string; wallet?: Wallet }>(
      `/api/payments/deposits/${encodeURIComponent(refToVerify)}/verify`,
      { method: 'POST' }
    )
      .then((res) => {
        if (res.wallet) applyServerWallet(res.wallet, { isMutation: true });
        setPaymentBanner(res.message);
        setView('DEPOSIT');
      })
      .catch((err) => {
        setPaymentBanner(
          err instanceof Error ? err.message : `Unable to verify deposit ${refToVerify}.`
        );
      });
  }, [user, pendingPaymentRef, applyServerWallet]);

  // Quietly warm Open Bets & live badge count as soon as user session is active
  useEffect(() => {
    if (!user?.id) {
      setRecentPlacedBets([]);
      return;
    }
    let cancelled = false;
    const reqSeq = walletMutationSeqRef.current;
    apiFetch<{ bets: BetRecord[]; wallet?: Wallet }>('/api/bets/my')
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.bets)) {
          handleBetsLoadedFromServer(res.bets);
        }
        if (res.wallet) {
          applyServerWallet(res.wallet, { requestSeq: reqSeq });
        }
      })
      .catch(() => {
        // Warmup is best-effort
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, applyServerWallet, handleBetsLoadedFromServer]);

  // Detect newly won bets, sync updated wallet balance safely (never reverting a newer stake), and display Trophy overlay
  useEffect(() => {
    if (!user) {
      setWinQueue([]);
      return;
    }
    let cancelled = false;

    const checkRecentWins = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      const reqSeq = walletMutationSeqRef.current;
      try {
        const res = await apiFetch<{ wins: BetRecord[]; wallet?: Wallet }>('/api/bets/recent-wins');
        if (cancelled) return;
        if (res.wallet) {
          applyServerWallet(res.wallet, { requestSeq: reqSeq });
        }
        const incoming = (res.wins ?? []).filter((w) => !celebratedIdsRef.current.has(w.id));
        if (incoming.length > 0) {
          setWinQueue((prev) => {
            const existingIds = new Set(prev.map((x) => x.id));
            const additions = incoming.filter((x) => !existingIds.has(x.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        }
      } catch {
        // Silent background check; retry on next tick or focus
      }
    };

    void checkRecentWins();
    const interval = window.setInterval(() => {
      void checkRecentWins();
    }, 12_000);

    const onFocusOrVisible = () => {
      if (document.visibilityState !== 'hidden') {
        void checkRecentWins();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [user?.id, applyServerWallet]);

  function acknowledgeActiveWin(betId: string) {
    celebratedIdsRef.current.add(betId);
    try {
      const compact = Array.from(celebratedIdsRef.current).slice(-200);
      localStorage.setItem('strikebet_celebrated_wins', JSON.stringify(compact));
    } catch {
      // ignore storage errors
    }
    setWinQueue((prev) => prev.filter((b) => b.id !== betId));
    apiFetch(`/api/bets/${encodeURIComponent(betId)}/ack-win`, { method: 'POST' }).catch(() => {});
  }

  function toggleSelection(sel: SlipSelection) {
    setSlipSelections((prev) => {
      const exact = prev.find(
        (x) =>
          x.fixtureId === sel.fixtureId &&
          x.marketKey === sel.marketKey &&
          x.selectionKey === sel.selectionKey
      );
      if (exact) {
        return prev.filter((x) => x.fixtureId !== sel.fixtureId);
      }
      const withoutSameFixture = prev.filter((x) => x.fixtureId !== sel.fixtureId);
      return [...withoutSameFixture, sel];
    });
  }

  function loadSelectionsIntoSlip(next: SlipSelection[]) {
    setSlipSelections(next);
    if (window.innerWidth < 1024) {
      setMobileSlipOpen(true);
    }
  }

  function openRegisterPage() {
    setAuthOpen(false);
    setMobileMenuOpen(false);
    setView('REGISTER');
    if (!window.location.pathname.startsWith('/register')) {
      const nextUrl = referralCode
        ? `/register?ref=${encodeURIComponent(referralCode)}`
        : '/register';
      window.history.pushState(null, '', nextUrl);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function navigate(nextView: AppView, leagueId = '') {
    if (nextView === 'HISTORY') setMyBetsTab('HISTORY');
    else if (nextView === 'MY_BETS') setMyBetsTab('OPEN');
    if (nextView !== 'REGISTER' && window.location.pathname.startsWith('/register')) {
      window.history.pushState(null, '', '/');
    }
    setView(nextView);
    setSelectedLeagueId(leagueId);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear local state regardless
    }
    walletMutationSeqRef.current += 1;
    setAuthToken(null);
    setUser(null);
    setWallet(null);
    setRecentPlacedBets([]);
    setWinQueue([]);
    navigate('HOME');
  }

  const primaryNav: Array<{ id: AppView; label: string }> = [
    { id: 'HOME', label: 'Sports' },
    { id: 'LIVE', label: 'Live' },
    { id: 'VIRTUAL', label: 'Virtual' },
    { id: 'EGAMES', label: 'E-Games' },
    { id: 'CASINO', label: 'ADD GAMES' },
    { id: 'PROMOTIONS', label: 'Promotions' },
  ];

  const isSportsbookView =
    view === 'HOME' ||
    view === 'LIVE' ||
    view === 'UPCOMING' ||
    view === 'POPULAR' ||
    view === 'TODAY' ||
    view === 'TOMORROW' ||
    view === 'LEAGUES' ||
    view === 'VIRTUAL';

  const isMainAdmin =
    user?.role === 'ADMIN' || user?.email?.toLowerCase() === 'nextwinservice@gmail.com';
  const isSubAdmin = user?.role === 'SUB_ADMIN' && !isMainAdmin;
  const canOpenAdmin = Boolean(isMainAdmin || isSubAdmin);

  if (view === 'REGISTER') {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <RegisterPage
          initialReferralCode={referralCode}
          onSuccess={(u, w) => {
            authInitializedByActionRef.current = true;
            setUser(u);
            applyServerWallet(w, { isMutation: true });
            const isAdminAccount =
              u.role === 'ADMIN' || u.email.toLowerCase() === 'nextwinservice@gmail.com';
            if (isAdminAccount) {
              navigate('ADMIN');
            } else if (u.role === 'SUB_ADMIN') {
              navigate('SUBADMIN');
            } else {
              navigate('ACCOUNT');
            }
          }}
          onSignIn={() => {
            navigate('HOME');
            setAuthInitialTab('LOGIN');
            setAuthOpen(true);
          }}
          onBackToSportsbook={() => navigate('HOME')}
        />
      </Suspense>
    );
  }

  if (view === 'ADMIN' && canOpenAdmin && user) {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <AdminDashboard
          user={user}
          onSettingsUpdated={(nextSettings) => setSettings(nextSettings)}
          onWalletUpdated={(nextWallet) => applyServerWallet(nextWallet, { isMutation: true })}
          onExitToSportsbook={() => {
            navigate('HOME');
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#F6F6F7] text-[#111114] dark:bg-[#0A0A0C] dark:text-[#F4F4F6]">
      {/* Reference-Matched Red Top Bar */}
      <header
        className={`sticky top-0 z-40 h-14 w-full bg-[#E41827] text-white shadow-sm ${
          view === 'ACCOUNT' ||
          view === 'DEPOSIT' ||
          view === 'WITHDRAW' ||
          view === 'MY_BETS' ||
          view === 'HISTORY'
            ? 'hidden lg:block'
            : ''
        }`}
      >
        <div className="flex h-full w-full items-center justify-between gap-1.5 px-2.5 sm:gap-3 sm:px-4 lg:px-5">
          {/* Zone 1: Brand wordmark */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="hidden h-8 w-8 items-center justify-center rounded-lg text-white hover:bg-white/15 md:flex lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setRequestedFixtureId(null);
                navigate('HOME');
              }}
              className="flex items-center gap-1 whitespace-nowrap shrink-0 sm:gap-1.5"
            >
              <StrikeMark />
              <span className="font-display text-[19px] font-black italic tracking-wide text-white sm:text-[22px]">
                STRIKEBET
              </span>
              {view === 'CASINO' && (
                <span className="ml-0.5 rounded-full bg-white px-2 py-0.5 font-display text-[10.5px] font-black uppercase tracking-wide text-[#E41827] sm:px-2.5 sm:text-[12px]">
                  GAMES
                </span>
              )}
            </button>
          </div>

          {/* Zone 2: Concise desktop single-line nav links */}
          <nav className="hidden items-center gap-6 text-[13px] font-semibold lg:flex">
            {primaryNav.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`border-b-2 py-4 whitespace-nowrap shrink-0 transition-colors ${
                  view === item.id
                    ? 'border-white text-white'
                    : 'border-transparent text-red-100 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Compact Theme Toggle + Search + Deposit + Balance Pill */}
          <div className="flex min-w-0 items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 sm:h-8 sm:w-8"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-200 sm:h-4 sm:w-4" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-white sm:h-4 sm:w-4" />
              )}
            </button>
            {view !== 'CASINO' && (
              <button
                type="button"
                onClick={() => setHeaderSearchOpen((prev) => !prev)}
                aria-label="Search matches"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 sm:h-8 sm:w-8"
              >
                <Search className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
              </button>
            )}
            {user ? (
              <>
                {canOpenAdmin && (
                  <button
                    type="button"
                    onClick={() => navigate(isSubAdmin ? 'SUBADMIN' : 'ADMIN')}
                    title={isSubAdmin ? 'Open Sub-Admin Sales Dashboard' : 'Open Admin Dashboard'}
                    className={`inline-flex h-7 items-center gap-1 rounded-[4px] px-2 text-[10.5px] font-bold whitespace-nowrap shrink-0 transition-colors sm:h-7.5 sm:gap-1.5 sm:px-2.5 sm:text-[11.5px] ${
                      (isSubAdmin && view === 'SUBADMIN') || (isMainAdmin && view === 'ADMIN')
                        ? 'bg-white text-[#E41827] ring-1 ring-white'
                        : 'border border-white/30 bg-[#111419] text-white hover:bg-neutral-900'
                    }`}
                  >
                    {isSubAdmin ? (
                      <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="sm:hidden">{isSubAdmin ? 'Sales' : 'Admin'}</span>
                    <span className="hidden sm:inline">
                      {isSubAdmin ? 'Sub-Admin' : 'Admin'}
                    </span>
                  </button>
                )}
                {view !== 'CASINO' && (
                  <button
                    type="button"
                    onClick={() => navigate('DEPOSIT')}
                    className="h-7 rounded-[4px] bg-white px-2 text-[10.5px] font-bold text-[#E41827] whitespace-nowrap shrink-0 hover:bg-red-50 sm:h-7.5 sm:px-2.5 sm:text-[11.5px]"
                  >
                    Deposit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('ACCOUNT')}
                  title={formatGhs(wallet?.availableBalance ?? 0)}
                  className="inline-flex h-7 max-w-[114px] items-center gap-1 rounded-[4px] border border-white/80 bg-transparent px-1.5 text-[10px] font-bold text-white whitespace-nowrap shrink-0 hover:bg-white/10 sm:h-7.5 sm:max-w-none sm:gap-1.5 sm:px-2 sm:text-[11px]"
                >
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[conic-gradient(from_180deg,#0EA5E9,#10B981,#FACC15,#2563EB,#0EA5E9)] text-[8px] font-black text-white sm:h-4 sm:w-4 sm:text-[9px]">
                    {user.fullName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="truncate font-mono tabular-nums">
                    {formatGhs(wallet?.availableBalance ?? 0)}
                  </span>
                </button>
              </>
            ) : (
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAuthInitialTab('LOGIN');
                    setAuthOpen(true);
                  }}
                  className="h-7 rounded-[4px] border border-white/80 bg-transparent px-2 text-[10.5px] font-bold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-white/10 sm:h-8 sm:px-2.5 sm:text-xs"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={openRegisterPage}
                  className="h-7 rounded-[4px] bg-white px-2 text-[10.5px] font-bold text-[#E41827] whitespace-nowrap shrink-0 transition-colors hover:bg-red-50 sm:h-8 sm:px-3 sm:text-xs"
                >
                  Register
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Inline Header Search Bar */}
        {headerSearchOpen && (
          <div className="border-t border-red-700/40 bg-[#C81220] px-4 py-2">
            <div className="mx-auto flex max-w-2xl items-center gap-2">
              <input
                type="text"
                autoFocus
                value={headerSearchQuery}
                onChange={(e) => {
                  setHeaderSearchQuery(e.target.value);
                  if (!isSportsbookView) setView('HOME');
                }}
                placeholder="Search team, league, or fixture..."
                className="h-9 flex-1 rounded-md bg-white px-3 text-xs text-neutral-900 placeholder-neutral-500 outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setHeaderSearchQuery('');
                  setHeaderSearchOpen(false);
                }}
                aria-label="Close search"
                className="rounded-md bg-black/20 p-2 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main 3-Column Sportsbook Shell — Full Viewport Width */}
      <div className="flex w-full items-start">
        {/* Desktop Left Navigation Rail */}
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[220px] shrink-0 overflow-y-auto border-r border-neutral-200 bg-white px-3.5 py-5 lg:block dark:border-neutral-800 dark:bg-[#0E0E12]">
          {user && canOpenAdmin && (
            <div className="mb-4 space-y-1.5 rounded-xl border border-red-200 bg-red-50/70 p-2.5 dark:border-red-900/40 dark:bg-[#171216]">
              <p className="px-1 text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                {isSubAdmin ? 'Sub-Admin Portal' : 'Admin Portal'}
              </p>
              {isSubAdmin ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('SUBADMIN')}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-bold transition-colors ${
                      view === 'SUBADMIN'
                        ? 'bg-[#E41827] text-white shadow-sm'
                        : 'bg-[#111419] text-white hover:bg-[#E41827]'
                    }`}
                  >
                    <BarChart3 className="h-4 w-4 shrink-0" />
                    <span className="truncate">Sub-Admin Sales</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('ADMIN')}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] font-semibold transition-colors ${
                      view === 'ADMIN'
                        ? 'bg-red-600 text-white'
                        : 'text-neutral-700 hover:bg-white dark:text-neutral-300 dark:hover:bg-neutral-800/80'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Sub-Admin Controls</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('ADMIN')}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-bold transition-colors ${
                      view === 'ADMIN'
                        ? 'bg-[#E41827] text-white shadow-sm'
                        : 'bg-[#111419] text-white hover:bg-[#E41827]'
                    }`}
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span className="truncate">Admin Dashboard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('SUBADMIN')}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] font-semibold transition-colors ${
                      view === 'SUBADMIN'
                        ? 'bg-red-600 text-white'
                        : 'text-neutral-700 hover:bg-white dark:text-neutral-300 dark:hover:bg-neutral-800/80'
                    }`}
                  >
                    <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Referral Sales</span>
                  </button>
                </>
              )}
            </div>
          )}
          <div className="space-y-1 text-sm">
            {(
              [
                ['HOME', 'Home'],
                ['LIVE', 'Live Football'],
                ['TODAY', "Today's Matches"],
                ['TOMORROW', "Tomorrow's Matches"],
                ['POPULAR', 'Popular Matches'],
                ['UPCOMING', 'Upcoming Matches'],
                ['LEAGUES', 'Leagues & Tables'],
                ['VIRTUAL', 'Virtual Football'],
                ['EGAMES', 'E-Games'],
                ['CASINO', 'ADD GAMES · Casino'],
                ['PROMOTIONS', 'Promotions'],
              ] as Array<[AppView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className={`block w-full rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                  view === id && !selectedLeagueId
                    ? 'bg-red-600 text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800/80'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="my-5 border-t border-neutral-200 dark:border-neutral-800" />

          <div className="space-y-1 text-sm">
            {(
              [
                ['MY_BETS', 'My Bets'],
                ['HISTORY', 'Betting History'],
                ['DEPOSIT', 'Deposit (GHS)'],
                ['WITHDRAW', 'Withdraw'],
                ['ACCOUNT', 'My Account'],
              ] as Array<[AppView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                  view === id
                    ? 'bg-red-600 text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800/80'
                }`}
              >
                <span>{label}</span>
                {id === 'MY_BETS' && openBetsCount > 0 && (
                  <span
                    className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-black ${
                      view === id
                        ? 'bg-white text-[#E41827]'
                        : 'bg-[#0D9737] text-white'
                    }`}
                  >
                    {openBetsCount}
                  </span>
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => openVerifyBet('')}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-[#29B249]"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Verify Bet Code</span>
            </button>
          </div>

          {leagues.length > 0 && (
            <>
              <div className="my-5 border-t border-neutral-200 dark:border-neutral-800" />
              <div className="space-y-1">
                <p className="px-3 pb-1 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  Competitions
                </p>
                {leagues
                  .filter((l) => l.category === 'FOOTBALL')
                  .map((league) => (
                    <button
                      key={league.id}
                      type="button"
                      onClick={() => navigate('HOME', league.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                        selectedLeagueId === league.id
                          ? 'bg-neutral-200 text-neutral-900 dark:bg-neutral-800 dark:text-white'
                          : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800/70'
                      }`}
                    >
                      <LeagueBadge
                        code={league.badgeCode}
                        name={league.name}
                        accentColor={league.accentColor}
                        logoUrl={league.logoUrl}
                      />
                      <span className="truncate">{league.name}</span>
                    </button>
                  ))}
              </div>
            </>
          )}

          <div className="mt-6 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-300 py-2 text-xs font-medium text-neutral-700 hover:border-red-500 dark:border-neutral-700 dark:text-neutral-300"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            </button>
          </div>
        </aside>

        {/* Center Main Content */}
        <main
          className={`min-w-0 flex-1 pb-24 lg:pb-10 ${
            isSportsbookView ? 'px-0 pt-0 lg:px-4 lg:pt-4' : 'px-4 py-5 lg:px-6'
          }`}
        >
          {paymentBanner && (
            <div className="mx-3 mt-3 mb-3 flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 lg:mx-0 lg:mt-0">
              <span>{paymentBanner}</span>
              <button
                type="button"
                onClick={() => setPaymentBanner(null)}
                className="shrink-0 font-bold hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}
          {isSportsbookView && (
            <SportsbookView
              view={view}
              selectedLeagueId={selectedLeagueId}
              onSelectLeague={(id) => {
                setSelectedLeagueId(id);
                if (id) setView('HOME');
              }}
              onChangeView={(v) => navigate(v)}
              slipSelections={slipSelections}
              onToggleSelection={toggleSelection}
              onLoadSelections={loadSelectionsIntoSlip}
              settings={settings}
              searchQuery={headerSearchQuery}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onOpenBetSlipCodeHub={openBetSlipCodeHub}
              onOpenVerifyBet={openVerifyBet}
              externalOpenFixtureId={requestedFixtureId}
              externalOpenFixtureSeq={requestedFixtureSeq}
              user={user}
              wallet={wallet}
              onRequireAuth={() => {
                setAuthInitialTab('LOGIN');
                setAuthOpen(true);
              }}
              onBetPlaced={handleBetPlaced}
              onOpenMyBets={(tab) => {
                if (tab) setMyBetsTab(tab);
                setView('MY_BETS');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {view === 'EGAMES' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <EGamesDashboard />
            </Suspense>
          )}

          {view === 'CASINO' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <CasinoGamesView user={user} onRequireAuth={() => setAuthOpen(true)} />
            </Suspense>
          )}

          {view === 'PROMOTIONS' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <PromotionsView />
            </Suspense>
          )}

          {(view === 'MY_BETS' || view === 'HISTORY') && (
            <MyBetsView
              user={user}
              wallet={wallet}
              onRequireAuth={() => {
                setAuthInitialTab('LOGIN');
                setAuthOpen(true);
              }}
              onOpenRegister={openRegisterPage}
              onWalletUpdated={(w) => applyServerWallet(w)}
              onCashoutCelebration={(cashedOutBet, nextWallet) => {
                applyServerWallet(nextWallet, { isMutation: true });
                setRecentPlacedBets((prev) => mergeBetLists([cashedOutBet], prev));
                celebratedIdsRef.current.delete(cashedOutBet.id);
                setWinQueue((prev) => [
                  cashedOutBet,
                  ...prev.filter((item) => item.id !== cashedOutBet.id),
                ]);
              }}
              onWinDetected={(wonBet) => {
                if (celebratedIdsRef.current.has(wonBet.id)) return;
                setWinQueue((prev) =>
                  prev.some((item) => item.id === wonBet.id) ? prev : [...prev, wonBet]
                );
              }}
              onLoadSelections={loadSelectionsIntoSlip}
              onNavigateHome={() => navigate('HOME')}
              onOpenDeposit={() => navigate('DEPOSIT')}
              onOpenSupport={() => navigate('ACCOUNT')}
              onOpenVerifyModal={(code) => openVerifyBet(code)}
              initialTab={myBetsTab}
              refreshTrigger={betsRefreshVersion}
              recentPlacedBets={recentPlacedBets}
              onBetsLoaded={handleBetsLoadedFromServer}
            />
          )}

          {(view === 'DEPOSIT' || view === 'WITHDRAW') && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <WalletPaymentsView
                mode={view}
                user={user}
                onRequireAuth={() => setAuthOpen(true)}
                onWalletUpdated={(w) => applyServerWallet(w, { isMutation: true })}
                onBackToAccount={() => navigate('ACCOUNT')}
                onOpenSupport={() => navigate('ACCOUNT')}
              />
            </Suspense>
          )}

          {view === 'ACCOUNT' && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <AccountView
                user={user}
                wallet={wallet}
                theme={theme}
                onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                onRequireAuth={() => {
                  setAuthInitialTab('LOGIN');
                  setAuthOpen(true);
                }}
                onOpenRegister={openRegisterPage}
                onUserUpdated={(u) => setUser(u)}
                onLogout={() => void handleLogout()}
                onOpenAdmin={() => navigate('ADMIN')}
                onOpenSubAdmin={() => navigate('SUBADMIN')}
                onNavigate={(nextView) => navigate(nextView)}
              />
            </Suspense>
          )}

          {view === 'ADMIN' && canOpenAdmin && user && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <AdminDashboard
                user={user}
                onSettingsUpdated={(nextSettings) => setSettings(nextSettings)}
                onWalletUpdated={(nextWallet) =>
                  applyServerWallet(nextWallet, { isMutation: true })
                }
                onExitToSportsbook={() => navigate('HOME')}
              />
            </Suspense>
          )}

          {view === 'SUBADMIN' && (user?.role === 'SUB_ADMIN' || user?.role === 'ADMIN') && (
            <Suspense fallback={<ViewLoadingFallback />}>
              <SubAdminConsole currentUserRole={user.role} />
            </Suspense>
          )}

          {view !== 'ACCOUNT' && (
            <footer className="mt-12 border-t border-neutral-200 pt-6 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="font-semibold text-neutral-800 dark:text-neutral-200">
                  STRIKEBET · 18+ Play Responsibly
                </p>
                <p>
                  {settings?.realMoneyBettingEnabled
                    ? 'Licensed live sportsbook mode'
                    : 'Real-money betting remains disabled until Ghanaian regulatory licensing and payment approvals are verified.'}
                </p>
              </div>
            </footer>
          )}
        </main>

        {/* Desktop Right Sticky Bet Slip (occupies right side from lg upward) */}
        <aside className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-[330px] shrink-0 border-l border-neutral-200 lg:block xl:w-[360px] dark:border-neutral-800">
          <BetSlip
            selections={slipSelections}
            onRemove={(fixtureId) =>
              setSlipSelections((prev) => prev.filter((x) => x.fixtureId !== fixtureId))
            }
            onClear={() => setSlipSelections([])}
            onUpdateSelections={(next) => setSlipSelections(next)}
            settings={settings}
            user={user}
            wallet={wallet}
            onRequireAuth={() => setAuthOpen(true)}
            onBetPlaced={handleBetPlaced}
            onOpenMyBets={(tab) => {
              if (tab) setMyBetsTab(tab);
              setView('MY_BETS');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            openCodeHubTrigger={codeHubTrigger}
            onOpenFixtureById={openFixtureMarketplace}
          />
        </aside>
      </div>

      {/* Floating Green Bet Slip Button (mobile & tablet, hidden on Games, Me, Deposit & Withdraw, and empty Open Bets) */}
      {view !== 'CASINO' &&
        view !== 'EGAMES' &&
        view !== 'ACCOUNT' &&
        view !== 'DEPOSIT' &&
        view !== 'WITHDRAW' &&
        ((view !== 'MY_BETS' && view !== 'HISTORY') || slipSelections.length > 0) && (
        <button
          type="button"
          onClick={() => setMobileSlipOpen(true)}
          aria-label={`Open bet slip (${slipSelections.length} selections)`}
          className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#0D9737] text-white shadow-[0_6px_20px_rgba(13,151,55,0.45)] ring-2 ring-white/25 transition-transform active:scale-95 lg:hidden"
        >
          <Ticket className="h-6 w-6" />
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white px-1 font-mono text-[11px] font-black text-[#111827] shadow">
            {slipSelections.length}
          </span>
        </button>
      )}

      {/* Theme-Aware Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className={`fixed bottom-0 left-0 right-0 z-40 grid h-16 items-center border-t border-neutral-200 bg-white text-neutral-500 shadow-[0_-2px_10px_rgba(0,0,0,0.06)] dark:border-neutral-800 dark:bg-[#14171C] dark:text-neutral-400 lg:hidden ${
          user && canOpenAdmin ? 'grid-cols-6' : 'grid-cols-5'
        }`}
      >
        {(
          [
            ['HOME', 'Home', Home],
            ['MENU', 'AZ Menu', Menu],
            ['CASINO', 'Games', Gamepad2],
            ['MY_BETS', 'Open Bets', Repeat2],
            ...(user && canOpenAdmin
              ? ([
                  isSubAdmin
                    ? ['SUBADMIN', 'Sub-Admin', BarChart3]
                    : ['ADMIN', 'Admin', ShieldCheck],
                ] as const)
              : []),
            ['ACCOUNT', 'Me', UserIcon],
          ] as Array<['HOME' | 'MENU' | 'CASINO' | 'MY_BETS' | 'SUBADMIN' | 'ADMIN' | 'ACCOUNT', string, typeof Home]>
        ).map(([id, label, Icon]) => {
          const active =
            id === 'MENU'
              ? mobileMenuOpen
              : id === 'HOME'
                ? isSportsbookView
                : view === id;
          const isAdminNavItem = id === 'SUBADMIN' || id === 'ADMIN';
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === 'MENU') setMobileMenuOpen(true);
                else {
                  setMobileSlipOpen(false);
                  navigate(id);
                }
              }}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active
                  ? 'text-[#E41827] dark:text-white'
                  : isAdminNavItem
                    ? 'text-[#E41827] dark:text-red-400'
                    : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className={`h-5 w-5 ${id === 'CASINO' && !active ? 'text-[#818CF8]' : ''}`} />
                {id === 'MY_BETS' && openBetsCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0D9737] px-1 font-mono text-[9.5px] font-black leading-none text-white shadow">
                    {openBetsCount > 99 ? '99+' : openBetsCount}
                  </span>
                )}
              </span>
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 overflow-y-auto bg-white p-5 dark:bg-[#0E0E12]">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src={STRIKEBET_LOGO_URL}
                  alt="STRIKEBET"
                  className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-red-600/40 shadow-sm"
                />
                <span className="font-display text-2xl font-bold">STRIKEBET</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {user && canOpenAdmin && (
              <div className="mb-4 space-y-2 rounded-xl border border-red-200 bg-red-50/80 p-3 dark:border-red-900/50 dark:bg-[#171216]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
                  {isSubAdmin ? 'Sub-Admin Portal' : 'Admin Portal'}
                </p>
                {isSubAdmin ? (
                  <>
                    <button
                      type="button"
                      onClick={() => navigate('SUBADMIN')}
                      className="flex w-full items-center gap-2.5 rounded-lg bg-[#E41827] px-3 py-2.5 text-left text-sm font-bold text-white shadow-sm hover:bg-red-700"
                    >
                      <BarChart3 className="h-4 w-4 shrink-0" />
                      <span>
                        <span className="block leading-tight">Sub-Admin Sales</span>
                        <span className="block text-[10.5px] font-normal text-red-100">
                          View deposits, sales &amp; commissions
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('ADMIN')}
                      className="flex w-full items-center gap-2 rounded-lg bg-white px-3 py-2 text-left text-xs font-semibold text-neutral-800 hover:bg-neutral-100 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[#E41827]" />
                      <span>Sub-Admin Controls</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => navigate('ADMIN')}
                      className="flex w-full items-center gap-2.5 rounded-lg bg-[#E41827] px-3 py-2.5 text-left text-sm font-bold text-white shadow-sm hover:bg-red-700"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span>
                        <span className="block leading-tight">Owner Admin Dashboard</span>
                        <span className="block text-[10.5px] font-normal text-red-100">
                          All sub-admin sales, users &amp; controls
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('SUBADMIN')}
                      className="flex w-full items-center gap-2 rounded-lg bg-white px-3 py-2 text-left text-xs font-semibold text-neutral-800 hover:bg-neutral-100 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <BarChart3 className="h-4 w-4 shrink-0 text-[#0D9737]" />
                      <span>Referral Sales Console</span>
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="space-y-1 text-sm">
              {(
                [
                  ['HOME', 'Home'],
                  ['LIVE', 'Live Football'],
                  ['TODAY', "Today's Matches"],
                  ['TOMORROW', "Tomorrow's Matches"],
                  ['POPULAR', 'Popular Matches'],
                  ['UPCOMING', 'Upcoming Matches'],
                  ['LEAGUES', 'Leagues & Tables'],
                  ['VIRTUAL', 'Virtual Football'],
                  ['EGAMES', 'E-Games'],
                  ['CASINO', 'ADD GAMES · Casino'],
                  ['PROMOTIONS', 'Promotions'],
                  ['MY_BETS', 'My Bets'],
                  ['DEPOSIT', 'Deposit (GHS)'],
                  ['WITHDRAW', 'Withdraw'],
                  ['ACCOUNT', 'My Account'],
                ] as Array<[AppView, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate(id)}
                  className={`block w-full rounded-lg px-3 py-2.5 text-left font-medium ${
                    view === id
                      ? 'bg-red-600 text-white'
                      : 'text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => openVerifyBet('')}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left font-semibold text-emerald-600 hover:bg-emerald-500/10 dark:text-[#29B249]"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Verify Bet Code</span>
              </button>
            </div>
            <div className="mt-5 border-t border-neutral-200 pt-4 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-300 py-2.5 text-xs font-semibold text-neutral-700 hover:border-red-500 dark:border-neutral-700 dark:text-neutral-200"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>{theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close drawer backdrop"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/60"
          />
        </div>
      )}

      {/* Mobile / Tablet Slide-Up Bet Slip Sheet */}
      {mobileSlipOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/70 backdrop-blur-sm lg:hidden">
          <div className="max-h-[88vh] overflow-hidden rounded-t-2xl border-t border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
            <div className="h-[82vh]">
              <BetSlip
                selections={slipSelections}
                onRemove={(fixtureId) =>
                  setSlipSelections((prev) => prev.filter((x) => x.fixtureId !== fixtureId))
                }
                onClear={() => setSlipSelections([])}
                onUpdateSelections={(next) => setSlipSelections(next)}
                settings={settings}
                user={user}
                wallet={wallet}
                onRequireAuth={() => {
                  setMobileSlipOpen(false);
                  setAuthOpen(true);
                }}
                onBetPlaced={handleBetPlaced}
                onOpenMyBets={(tab) => {
                  if (tab) setMyBetsTab(tab);
                  setMobileSlipOpen(false);
                  setView('MY_BETS');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onCloseSheet={() => setMobileSlipOpen(false)}
                openCodeHubTrigger={codeHubTrigger}
                onOpenFixtureById={openFixtureMarketplace}
              />
            </div>
          </div>
        </div>
      )}

      {/* Auth Modal */}
      <AuthModal
        open={authOpen}
        initialTab={authInitialTab}
        initialReferralCode={referralCode}
        onClose={() => {
          setAuthOpen(false);
          setAuthInitialTab('LOGIN');
        }}
        onOpenRegister={openRegisterPage}
        onSuccess={(u, w) => {
          authInitializedByActionRef.current = true;
          setUser(u);
          applyServerWallet(w, { isMutation: true });
        }}
      />

      {/* Immediate Transparent Golden Trophy Celebration Modal on Bet Win or Cashout */}
      {winQueue.length > 0 && (
        <Suspense fallback={null}>
          <WinCelebrationModal
            bet={winQueue[0]}
            onClose={() => acknowledgeActiveWin(winQueue[0].id)}
            onViewDetails={(winningBet) => {
              acknowledgeActiveWin(winningBet.id);
              setCelebratedDetailBet(winningBet);
            }}
          />
        </Suspense>
      )}

      {/* Direct Won / Cashout Ticket Slip when tapping "Details" from Trophy Celebration */}
      {celebratedDetailBet && (
        <Suspense fallback={null}>
          <TicketDetailsModal
            bet={celebratedDetailBet}
            onClose={() => setCelebratedDetailBet(null)}
            onNavigateHome={() => {
              setCelebratedDetailBet(null);
              navigate('HOME');
            }}
            onOpenSupport={() => {
              setCelebratedDetailBet(null);
              navigate('ACCOUNT');
            }}
            onOpenVerifyModal={(code) => {
              setCelebratedDetailBet(null);
              openVerifyBet(code);
            }}
          />
        </Suspense>
      )}

      {/* Verify Bet Modal */}
      {verifyModalOpen && (
        <Suspense fallback={null}>
          <VerifyBetModal
            open={verifyModalOpen}
            initialCode={verifyInitialCode}
            onClose={() => {
              setVerifyModalOpen(false);
              setVerifyInitialCode('');
            }}
          />
        </Suspense>
      )}

      {/* Instant Load Code Popup Sheet */}
      <LoadCodePopupSheet
        open={loadCodePopupOpen}
        onClose={() => setLoadCodePopupOpen(false)}
        slipSelections={slipSelections}
        user={user}
        wallet={wallet}
        settings={settings}
        onRequireAuth={() => {
          setAuthInitialTab('LOGIN');
          setAuthOpen(true);
        }}
        onOpenRegister={openRegisterPage}
        onOpenDeposit={() => navigate('DEPOSIT')}
        onLoadToBetSlip={(next) => setSlipSelections(next)}
        onBetPlaced={handleBetPlaced}
        onOpenMyBets={(tab) => {
          if (tab) setMyBetsTab(tab);
          setView('MY_BETS');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenFixtureById={openFixtureMarketplace}
      />
    </div>
  );
}
