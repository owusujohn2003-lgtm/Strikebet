import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  HelpCircle,
  Lock,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { apiFetch, cachedApiFetch, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBet,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import type {
  BetHistoryRecord,
  BetRecord,
  BookingCodeRecord,
  SlipSelection,
  UserProfile,
  Wallet,
} from '../types';
import { LeagueBadge } from './TeamCrest';

export type MyBetsTab = 'OPEN' | 'HISTORY' | 'BOOKINGS';

interface MyBetsViewProps {
  user: UserProfile | null;
  wallet?: Wallet | null;
  onRequireAuth: () => void;
  onOpenRegister?: () => void;
  onWalletUpdated: (wallet: Wallet) => void;
  onLoadSelections?: (selections: SlipSelection[]) => void;
  initialTab?: MyBetsTab;
}

function RecommendedRibbonIcon() {
  return (
    <svg
      width="22"
      height="26"
      viewBox="0 0 22 26"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M2.5 1.5C2.5 0.947715 2.94772 0.5 3.5 0.5H18.5C19.0523 0.5 19.5 0.947715 19.5 1.5V24.2C19.5 24.9949 18.6152 25.4712 17.9519 25.0329L11 20.4444L4.04808 25.0329C3.38484 25.4712 2.5 24.9949 2.5 24.2V1.5Z"
        fill="#0D9737"
      />
      <path
        d="M11 5.4L12.56 8.56L16.05 9.07L13.52 11.53L14.12 15.01L11 13.36L7.88 15.01L8.48 11.53L5.95 9.07L9.44 8.56L11 5.4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function formatCompactKickoff(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';

  const now = new Date();
  const fmtDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeStr = d
    .toLocaleTimeString('en-US', {
      timeZone: 'Africa/Accra',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .replace('am', 'AM')
    .replace('pm', 'PM');

  if (fmtDay.format(d) === fmtDay.format(now)) {
    return `Today ${timeStr}`;
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Accra',
    weekday: 'short',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${weekday}, ${month}/${day}, ${timeStr}`;
}

function LegLeagueIcon({
  logoUrl,
  badgeCode,
  leagueName,
  accentColor,
}: {
  logoUrl?: string | null;
  badgeCode?: string | null;
  leagueName: string;
  accentColor?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  if (logoUrl && !imgFailed) {
    return (
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white p-0.5 ring-1 ring-neutral-200/80">
        <img
          src={logoUrl}
          alt={leagueName}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-5 w-5 object-contain"
        />
      </div>
    );
  }
  return (
    <LeagueBadge
      code={badgeCode || leagueName.slice(0, 3).toUpperCase()}
      name={leagueName}
      accentColor={accentColor || '#3B1D60'}
    />
  );
}

export function MyBetsView({
  user,
  wallet,
  onRequireAuth,
  onOpenRegister,
  onWalletUpdated,
  onLoadSelections,
  initialTab = 'OPEN',
}: MyBetsViewProps) {
  const [tab, setTab] = useState<MyBetsTab>(initialTab);
  const [openBets, setOpenBets] = useState<BetRecord[]>([]);
  const [historyItems, setHistoryItems] = useState<BetHistoryRecord[]>([]);
  const [bookings, setBookings] = useState<BookingCodeRecord[]>([]);
  const [recommendedCodes, setRecommendedCodes] = useState<BookingCodeRecord[]>([]);
  const [recommendedLoading, setRecommendedLoading] = useState(true);
  const [recommendedOpen, setRecommendedOpen] = useState(true);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'WON' | 'LOST' | 'VOID' | 'CANCELLED'>('ALL');
  const [cashoutSupported, setCashoutSupported] = useState(false);
  const [cashoutNotice, setCashoutNotice] = useState(
    'Cash Out is not currently enabled on STRIKEBET. Open bets settle automatically once official match results are confirmed.'
  );
  const [cashoutModalOpen, setCashoutModalOpen] = useState(false);
  const [lookupPanelOpen, setLookupPanelOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [codeQuery, setCodeQuery] = useState('');
  const [lookupResult, setLookupResult] = useState<BookingCodeRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  async function loadRecommended() {
    setRecommendedLoading(true);
    try {
      const res = await cachedApiFetch<{ recommended: BookingCodeRecord[] }>(
        '/api/bookings/recommended',
        45_000
      );
      setRecommendedCodes(res.recommended ?? []);
    } catch {
      setRecommendedCodes([]);
    } finally {
      setRecommendedLoading(false);
    }
  }

  async function loadAll() {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [openRes, histRes, bookRes] = await Promise.all([
        apiFetch<{ bets: BetRecord[]; cashoutSupported?: boolean; cashoutNotice?: string }>(
          '/api/bets/open'
        ),
        apiFetch<{ history: BetHistoryRecord[] }>('/api/bets/history'),
        apiFetch<{ bookings: BookingCodeRecord[] }>('/api/bookings/my'),
      ]);
      setOpenBets(openRes.bets);
      setCashoutSupported(Boolean(openRes.cashoutSupported));
      if (openRes.cashoutNotice) setCashoutNotice(openRes.cashoutNotice);
      setHistoryItems(histRes.history);
      setBookings(bookRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bets and bookings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRecommended();
  }, []);

  useEffect(() => {
    void loadAll();
  }, [user]);

  async function cancelBet(betId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ bet: BetRecord; wallet: Wallet }>(`/api/bets/${betId}/cancel`, {
        method: 'POST',
      });
      onWalletUpdated(res.wallet);
      setNotice(`Bet ${res.bet.reference} cancelled and stake refunded to your wallet.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel bet.');
    }
  }

  async function handleLookupCode() {
    const clean = codeQuery.replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Enter a 7-character STRIKEBET booking code (e.g. K9W4M2R).');
      return;
    }
    setLookupLoading(true);
    setError(null);
    setNotice(null);
    setLookupResult(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>(
        `/api/bookings/${encodeURIComponent(clean)}`
      );
      setLookupResult(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking code not found.');
    } finally {
      setLookupLoading(false);
    }
  }

  function loadBookingIntoSlip(booking: BookingCodeRecord) {
    if (!onLoadSelections) return;
    const available = booking.selections.filter((s) => s.available !== false);
    if (available.length === 0) {
      setError('All matches on this booking code are closed or unavailable.');
      return;
    }
    const mapped: SlipSelection[] = available.map((s) => ({
      fixtureId: s.fixtureId,
      matchLabel: s.matchLabel,
      homeTeam: s.homeTeam,
      awayTeam: s.awayTeam,
      leagueName: s.leagueName,
      kickoffAt: s.kickoffAt,
      matchStatus: s.matchStatus,
      marketKey: s.marketKey,
      marketLabel: s.marketLabel,
      selectionKey: s.selectionKey,
      selectionLabel: s.selectionLabel,
      odds: s.currentOdds ?? s.oddsTaken,
      source: s.oddsSource,
    }));
    onLoadSelections(mapped);
    setError(null);
    setNotice(
      available.length < booking.selections.length
        ? `Added ${available.length} of ${booking.selections.length} available selections from ${booking.code} to your Betslip.`
        : `Added ${mapped.length} selections from ${booking.code} to your Betslip.`
    );
  }

  async function copyText(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setError(null);
      setCopiedCode(text);
      setNotice(`Copied ${label} (${text}).`);
      window.setTimeout(() => setCopiedCode((prev) => (prev === text ? null : prev)), 2000);
    } else {
      setError('Clipboard copy is unavailable in this browser.');
    }
  }

  async function shareReceipt(text: string, code: string) {
    try {
      if (navigator.share) {
        await navigator.share({ title: `STRIKEBET ${code}`, text });
        return;
      }
      const ok = await copyToClipboard(text);
      if (ok) {
        setError(null);
        setNotice(`Copied share details for ${code} — paste into WhatsApp or Telegram.`);
      }
    } catch {
      // User dismissed share sheet
    }
  }

  async function saveBetImage(bet: BetRecord) {
    setSavingId(bet.id);
    try {
      const name = await downloadReceiptPng(receiptFromBet(bet));
      setError(null);
      setNotice(`Downloaded ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create receipt image.');
    } finally {
      setSavingId(null);
    }
  }

  async function saveBookingImage(booking: BookingCodeRecord) {
    setSavingId(booking.id);
    try {
      const name = await downloadReceiptPng(receiptFromBooking(booking));
      setError(null);
      setNotice(`Downloaded ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create booking slip image.');
    } finally {
      setSavingId(null);
    }
  }

  const filteredHistory =
    historyFilter === 'ALL'
      ? historyItems
      : historyItems.filter((h) => h.outcome === historyFilter);

  function renderCodeCard(card: BookingCodeRecord) {
    const isCopied = copiedCode === card.code;
    return (
      <article
        key={card.id}
        className="overflow-hidden rounded-[6px] border border-[#E4E7EC] bg-white shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
      >
        {/* Mint-Green Header Strip: CODE | Folds: N | Odds: X.XX */}
        <div className="flex items-center justify-between gap-2 bg-[#D8EBD9] px-3.5 py-2">
          <button
            type="button"
            onClick={() => void copyText(card.code, 'booking code')}
            title="Tap to copy 7-character booking code"
            className="inline-flex items-center gap-1.5 font-sans text-[16px] font-black tracking-wide text-[#1E232B] hover:text-[#0D9737]"
          >
            <span>{card.code}</span>
            {isCopied ? (
              <Check className="h-3.5 w-3.5 text-[#0D9737]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#52606D]" />
            )}
          </button>

          <div className="flex items-baseline gap-1 text-[12.5px] font-medium text-[#5B6470]">
            <span>Folds:</span>
            <span className="font-sans text-[16px] font-extrabold tabular-nums text-[#1E232B]">
              {card.folds ?? card.selections.length}
            </span>
          </div>

          <div className="flex items-baseline gap-1 text-[12.5px] font-medium text-[#5B6470]">
            <span>Odds:</span>
            <span className="font-sans text-[16px] font-extrabold tabular-nums text-[#1E232B]">
              {card.combinedOdds.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Scrollable Match Legs List */}
        <div className="max-h-[244px] divide-y divide-[#F1F3F5] overflow-y-auto bg-white px-3 py-1">
          {card.selections.map((leg, i) => (
            <div key={`${leg.fixtureId}-${i}`} className="flex items-center justify-between gap-2.5 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <LegLeagueIcon
                  logoUrl={leg.leagueLogoUrl}
                  badgeCode={leg.leagueBadgeCode}
                  leagueName={leg.leagueName}
                  accentColor={leg.leagueAccentColor}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate leading-snug">
                    <span className="text-[13.5px] font-extrabold tabular-nums text-[#1E232B]">
                      {leg.selectionLabel} @{(leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                    </span>
                    <span className="mx-1.5 text-[#CBD2D9]">|</span>
                    <span className="text-[12.5px] font-medium text-[#8B939E]">
                      {leg.marketLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[12.5px] font-medium text-[#2E3440]">
                    {leg.homeTeam && leg.awayTeam ? (
                      <>
                        <span>{leg.homeTeam}</span>
                        <span className="mx-1 font-normal text-[#9CA3AF]">vs</span>
                        <span>{leg.awayTeam}</span>
                      </>
                    ) : (
                      leg.matchLabel
                    )}
                  </div>
                </div>
              </div>
              <div className="shrink-0 text-right text-[11.5px] font-medium whitespace-nowrap tabular-nums text-[#8B939E]">
                {formatCompactKickoff(leg.kickoffAt)}
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Footer Strip: Share + Copy + Image | Green Add to Betslip */}
        <div className="flex items-stretch justify-between border-t border-[#ECEFF2] bg-[#F4F6F8]">
          <div className="flex flex-1 items-center gap-2.5 px-3.5">
            <button
              type="button"
              onClick={() =>
                void shareReceipt(formatBookingShareText(receiptFromBooking(card)), card.code)
              }
              className="inline-flex min-h-[42px] items-center gap-1.5 text-[13.5px] font-bold text-[#0D9737] transition-colors hover:text-[#0A812E]"
            >
              <Share2 className="h-4 w-4" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() => void copyText(card.code, 'booking code')}
              aria-label={`Copy booking code ${card.code}`}
              title="Copy 7-character code"
              className="inline-flex min-h-[36px] items-center gap-1 rounded px-2 text-[11.5px] font-semibold text-[#5B6470] transition-colors hover:bg-white hover:text-[#1E232B]"
            >
              {isCopied ? <Check className="h-3.5 w-3.5 text-[#0D9737]" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isCopied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              disabled={savingId === card.id}
              onClick={() => void saveBookingImage(card)}
              aria-label={`Download booking image ${card.code}`}
              title="Download booking slip PNG"
              className="inline-flex min-h-[36px] items-center gap-1 rounded px-2 text-[11.5px] font-semibold text-[#5B6470] transition-colors hover:bg-white hover:text-[#1E232B] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Image</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadBookingIntoSlip(card)}
            className="min-h-[42px] shrink-0 whitespace-nowrap bg-[#0D9737] px-5 text-[14px] font-bold text-white transition-colors hover:bg-[#0A812E] active:bg-[#086F27]"
          >
            Add to Betslip
          </button>
        </div>
      </article>
    );
  }

  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100vh-4rem)] bg-[#FAFAFB] text-[#1E232B] lg:mx-0 lg:mt-0 lg:min-h-0 lg:overflow-hidden lg:rounded-xl lg:border lg:border-neutral-200 lg:shadow-sm">
      {/* Exact Reference Dark Charcoal Header Bar */}
      <div className="bg-[#2B3038] text-white">
        {/* Top Row: ? How to Cashout? | Register | Login */}
        <div className="flex items-center justify-between gap-2 px-4 pb-3.5 pt-3.5">
          <button
            type="button"
            onClick={() => setCashoutModalOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-[13.5px] font-semibold text-white/95 transition-opacity hover:opacity-80 whitespace-nowrap shrink-0"
          >
            <HelpCircle className="h-4.5 w-4.5 shrink-0" strokeWidth={2} />
            <span>How to Cashout?</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2.5 text-[13px] font-semibold whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => setLookupPanelOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 text-white/90 hover:text-white"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Find Code</span>
              </button>
              <span className="text-white/30" aria-hidden="true">
                |
              </span>
              <span className="font-mono text-[12.5px] font-bold tabular-nums text-[#7EE89E]">
                {formatGhs(wallet?.availableBalance ?? 0)}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-[14px] font-semibold whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (onOpenRegister) onOpenRegister();
                  else onRequireAuth();
                }}
                className="min-h-[36px] text-white transition-opacity hover:opacity-80"
              >
                Register
              </button>
              <span className="h-4 w-px bg-white/35" aria-hidden="true" />
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[36px] text-white transition-opacity hover:opacity-80"
              >
                Login
              </button>
            </div>
          )}
        </div>

        {/* Bottom 2-Tab Bar Flush to Bottom Edge: Open Bets | Bet History */}
        <div className="grid grid-cols-2 gap-2.5 px-5">
          <button
            type="button"
            onClick={() => setTab('OPEN')}
            className={`h-11 rounded-t-[4px] text-[14.5px] font-bold transition-colors whitespace-nowrap ${
              tab === 'OPEN' || tab === 'BOOKINGS'
                ? 'bg-[#FAFAFB] text-[#22262E]'
                : 'bg-[#454B56] text-white hover:bg-[#525965]'
            }`}
          >
            Open Bets{user && openBets.length > 0 ? ` (${openBets.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('HISTORY')}
            className={`h-11 rounded-t-[4px] text-[14.5px] font-bold transition-colors whitespace-nowrap ${
              tab === 'HISTORY'
                ? 'bg-[#FAFAFB] text-[#22262E]'
                : 'bg-[#454B56] text-white hover:bg-[#525965]'
            }`}
          >
            Bet History{user && historyItems.length > 0 ? ` (${historyItems.length})` : ''}
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {(error || notice) && (
        <div className="space-y-2 bg-[#FAFAFB] px-4 pt-3">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {notice && !error && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9737]" />
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Optional Collapsible 7-Character Code Lookup Bar */}
      {lookupPanelOpen && (
        <div className="border-b border-[#E6E9EE] bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B939E]" />
              <input
                type="text"
                value={codeQuery}
                onChange={(e) => setCodeQuery(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleLookupCode();
                }}
                placeholder="Enter 7-character booking code (e.g. K9W4M2R)"
                className="h-10 w-full rounded-[4px] border border-[#D1D5DB] bg-[#FAFAFB] pl-9 pr-3 font-mono text-xs uppercase tracking-wider text-[#1E232B] outline-none focus:border-[#0D9737]"
              />
            </div>
            <button
              type="button"
              disabled={lookupLoading}
              onClick={() => void handleLookupCode()}
              className="h-10 shrink-0 rounded-[4px] bg-[#0D9737] px-4 text-xs font-bold text-white hover:bg-[#0A812E] disabled:opacity-50"
            >
              {lookupLoading ? 'Finding...' : 'Load Code'}
            </button>
          </div>
          {lookupResult && (
            <div className="mt-3">{renderCodeCard(lookupResult)}</div>
          )}
        </div>
      )}

      {/* Upper Open Bets / Bet History Content Area */}
      <section className="bg-[#FAFAFB]">
        {!user ? (
          /* Exact Reference Logged-Out Prompt */
          <div className="px-6 py-12 text-center">
            <p className="mx-auto max-w-[260px] text-[15.5px] font-medium leading-[1.45] text-[#22262E]">
              {tab === 'HISTORY' ? (
                <>
                  Please Log In to see your
                  <br />
                  Bet History and Settled Bets
                </>
              ) : (
                <>
                  Please Log In to see your
                  <br />
                  Open Bets and Cashout Bets
                </>
              )}
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="mt-5 inline-flex min-h-[40px] min-w-[104px] items-center justify-center rounded-[3px] border border-[#0D9737] bg-white px-7 py-2 text-[14.5px] font-semibold text-[#0D9737] transition-colors hover:bg-[#0D9737]/5 active:bg-[#0D9737]/10"
            >
              Login
            </button>
          </div>
        ) : (
          <div className="space-y-3 px-3.5 py-4">
            {/* Compact Sub-Switcher for Open Bets vs Saved 7-Char Codes */}
            {(tab === 'OPEN' || tab === 'BOOKINGS') && (
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-md bg-[#ECEFF3] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setTab('OPEN')}
                    className={`rounded px-3 py-1.5 font-bold transition-colors ${
                      tab === 'OPEN'
                        ? 'bg-white text-[#1E232B] shadow-xs'
                        : 'text-[#5B6470] hover:text-[#1E232B]'
                    }`}
                  >
                    Open Bets ({openBets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('BOOKINGS')}
                    className={`rounded px-3 py-1.5 font-bold transition-colors ${
                      tab === 'BOOKINGS'
                        ? 'bg-white text-[#1E232B] shadow-xs'
                        : 'text-[#5B6470] hover:text-[#1E232B]'
                    }`}
                  >
                    Saved Codes ({bookings.length})
                  </button>
                </div>
                {!cashoutSupported && tab === 'OPEN' && (
                  <button
                    type="button"
                    onClick={() => setCashoutModalOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B6470] hover:text-[#1E232B]"
                  >
                    <Lock className="h-3 w-3" />
                    <span>Cashout Info</span>
                  </button>
                )}
              </div>
            )}

            {/* Settled History Filters */}
            {tab === 'HISTORY' && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(['ALL', 'WON', 'LOST', 'VOID', 'CANCELLED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setHistoryFilter(st)}
                    className={`rounded-[4px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      historyFilter === st
                        ? 'bg-[#2B3038] text-white'
                        : 'border border-[#DDE1E6] bg-white text-[#5B6470] hover:text-[#1E232B]'
                    }`}
                  >
                    {st === 'ALL' ? 'All Settled' : st.charAt(0) + st.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            )}

            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-28 animate-pulse rounded-[6px] bg-neutral-200" />
                ))}
              </div>
            ) : tab === 'OPEN' ? (
              openBets.length === 0 ? (
                <div className="rounded-[6px] border border-[#E5E8EC] bg-white px-5 py-8 text-center">
                  <p className="text-[14.5px] font-semibold text-[#1E232B]">
                    No Open Bets right now
                  </p>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    Pick matches from Recommended Football Codes below or build a slip to get started.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {openBets.map((bet) => (
                    <article
                      key={bet.id}
                      className="overflow-hidden rounded-[6px] border border-[#E4E7EC] bg-white shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#D8EBD9] px-3.5 py-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[13.5px] font-black text-[#1E232B]">
                            {bet.bookingCode || bet.reference}
                          </span>
                          <span className="text-[11.5px] font-medium text-[#52606D]">
                            {bet.betType} · {bet.mode}
                          </span>
                        </div>
                        <span className="text-[12px] font-extrabold text-[#0D9737]">
                          OPEN · {bet.selections.length} {bet.selections.length === 1 ? 'Fold' : 'Folds'}
                        </span>
                      </div>

                      <div className="divide-y divide-[#F1F3F5] px-3.5 py-1.5">
                        {bet.selections.map((leg, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 py-2 text-xs">
                            <div className="min-w-0 flex-1">
                              <div className="truncate leading-snug">
                                <span className="font-extrabold tabular-nums text-[#1E232B]">
                                  {leg.selectionLabel} @{leg.oddsTaken.toFixed(2)}
                                </span>
                                <span className="mx-1.5 text-[#CBD2D9]">|</span>
                                <span className="font-medium text-[#8B939E]">{leg.marketLabel}</span>
                              </div>
                              <div className="mt-0.5 truncate text-[12px] font-medium text-[#2E3440]">
                                {leg.homeTeam && leg.awayTeam
                                  ? `${leg.homeTeam} vs ${leg.awayTeam}`
                                  : leg.matchLabel}
                              </div>
                            </div>
                            {leg.kickoffAt && (
                              <span className="shrink-0 text-[11px] font-medium text-[#8B939E] tabular-nums">
                                {formatCompactKickoff(leg.kickoffAt)}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEFF2] bg-[#F4F6F8] px-3.5 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[#1E232B]">
                          <span>Stake: <strong>{formatGhs(bet.stakeGhs)}</strong></span>
                          <span>Odds: <strong>{bet.combinedOdds.toFixed(2)}</strong></span>
                          <span className="font-extrabold text-[#0D9737]">
                            Return: {formatGhs(bet.potentialWinGhs)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {bet.bookingCode && (
                            <button
                              type="button"
                              onClick={() => void copyText(bet.bookingCode!, 'booking code')}
                              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#D1D5DB] bg-white px-2.5 text-[11px] font-semibold text-[#1E232B] hover:border-[#0D9737]"
                            >
                              <Copy className="h-3 w-3" />
                              Copy Code
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={savingId === bet.id}
                            onClick={() => void saveBetImage(bet)}
                            className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#D1D5DB] bg-white px-2.5 text-[11px] font-semibold text-[#1E232B] hover:border-[#0D9737]"
                          >
                            <Download className="h-3 w-3" />
                            Image
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancelBet(bet.id)}
                            className="h-8 rounded-[4px] border border-red-300 bg-white px-2.5 text-[11px] font-semibold text-[#E41827] hover:bg-red-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )
            ) : tab === 'BOOKINGS' ? (
              bookings.length === 0 ? (
                <div className="rounded-[6px] border border-[#E5E8EC] bg-white px-5 py-8 text-center text-xs text-[#6B7280]">
                  No saved 7-character booking codes yet. Build a slip and tap{' '}
                  <strong className="text-[#1E232B]">Generate Booking Code</strong>.
                </div>
              ) : (
                <div className="space-y-3">{bookings.map((bk) => renderCodeCard(bk))}</div>
              )
            ) : filteredHistory.length === 0 ? (
              <div className="rounded-[6px] border border-[#E5E8EC] bg-white px-5 py-8 text-center text-xs text-[#6B7280]">
                No {historyFilter === 'ALL' ? 'settled' : historyFilter.toLowerCase()} bets found yet.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredHistory.map((item) => (
                  <article
                    key={item.id}
                    className="overflow-hidden rounded-[6px] border border-[#E4E7EC] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.05)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#ECEFF3] px-3.5 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#1E232B]">
                          {item.bookingCode || item.reference}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#5B6470]">
                          <Clock className="h-3 w-3" />
                          {formatGhanaDateTime(item.settledAt)}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-extrabold uppercase ${
                          item.outcome === 'WON'
                            ? 'text-[#0D9737]'
                            : item.outcome === 'LOST'
                              ? 'text-[#E41827]'
                              : 'text-[#5B6470]'
                        }`}
                      >
                        {item.outcome}
                      </span>
                    </div>

                    <div className="divide-y divide-[#F1F3F5] px-3.5 py-1.5">
                      {item.selections.map((leg, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                          <div className="min-w-0 truncate">
                            <span className="font-bold text-[#1E232B]">{leg.matchLabel}</span>
                            <span className="ml-2 text-[#6B7280]">
                              {leg.marketLabel}: {leg.selectionLabel}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono font-bold tabular-nums text-[#1E232B]">
                            {leg.oddsTaken.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF2] bg-[#F4F6F8] px-3.5 py-2 text-xs font-mono tabular-nums text-[#1E232B]">
                      <span>Stake: {formatGhs(item.stakeGhs)}</span>
                      <span>Odds: {item.combinedOdds.toFixed(2)}</span>
                      <span
                        className={`font-extrabold ${
                          item.outcome === 'WON' ? 'text-[#0D9737]' : 'text-[#1E232B]'
                        }`}
                      >
                        Final Return: {formatGhs(item.finalReturnGhs)}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recommended Football Codes Section (Exact Reference Match) */}
      <section className="border-t border-[#E6E9EE] bg-white">
        <button
          type="button"
          onClick={() => setRecommendedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAFB]"
        >
          <div className="flex items-center gap-2.5">
            <RecommendedRibbonIcon />
            <h2 className="font-sans text-[18px] font-extrabold tracking-tight text-[#1E232B]">
              Recommended Football Codes
            </h2>
          </div>
          {recommendedOpen ? (
            <ChevronUp className="h-5 w-5 text-[#1E232B]" />
          ) : (
            <ChevronDown className="h-5 w-5 text-[#1E232B]" />
          )}
        </button>

        {recommendedOpen && (
          <div className="space-y-3.5 bg-[#F7F8FA] px-3.5 pb-6 pt-1">
            {recommendedLoading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-64 animate-pulse rounded-[6px] bg-neutral-200/80" />
                ))}
              </div>
            ) : recommendedCodes.length === 0 ? (
              <div className="rounded-[6px] border border-[#E4E7EC] bg-white px-4 py-8 text-center text-xs text-[#6B7280]">
                No upcoming football fixtures available right now to build recommended codes.
              </div>
            ) : (
              recommendedCodes.map((card) => renderCodeCard(card))
            )}
          </div>
        )}
      </section>

      {/* How to Cashout? Modal */}
      {cashoutModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 text-[#1E232B] shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <div className="flex items-center gap-2 font-bold text-sm">
                <HelpCircle className="h-4.5 w-4.5 text-[#0D9737]" />
                <span>How to Cashout?</span>
              </div>
              <button
                type="button"
                onClick={() => setCashoutModalOpen(false)}
                aria-label="Close Cashout info"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#4B5563]">
              <p>{cashoutNotice}</p>
              <p>
                Open unsettled bets can be reviewed under <strong>Open Bets</strong>, and settled
                wagers appear automatically under <strong>Bet History</strong> as soon as official
                full-time results are verified.
              </p>
              <p>
                You can also tap any <strong>Recommended Football Code</strong> to copy its
                7-character code, download the booking slip image, or load all folds straight into
                your Betslip.
              </p>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setCashoutModalOpen(false)}
                className="h-9 rounded-[4px] bg-[#0D9737] px-5 text-xs font-bold text-white hover:bg-[#0A812E]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
