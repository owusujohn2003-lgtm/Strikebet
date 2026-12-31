import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  History,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import { getSystemBetName } from '../lib/systemBets';
import { TeamCrest } from './TeamCrest';
import type { BetRecord } from '../types';

interface AdminBetRow extends BetRecord {
  userEmail: string;
  userAccountId: string;
  userName: string;
}

interface AdminBetsSummary {
  totalBets: number;
  runningCount: number;
  wonCount: number;
  lostCount: number;
  voidCount: number;
  cashedOutCount: number;
  settlementFailuresCount: number;
  unsettledLiabilityGhs: number;
  openStakeGhs: number;
  totalStakesGhs: number;
  totalPayoutsGhs: number;
  netGamingRevenueGhs: number;
}

interface CashoutHistoryRow {
  id: string;
  offerId: string;
  betId: string;
  betReference: string;
  userId: string;
  userEmail: string;
  amountPesewas: number;
  amountGhs: number;
  maxQuotePesewas: number;
  isPartial: boolean;
  walletTxId: string | null;
  status: string;
  createdAt: string;
}

interface BetAuditLogRow {
  id: string;
  betId: string;
  betReference: string;
  userId: string;
  actorUserId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  reason: string | null;
  beforeState: Record<string, unknown>;
  afterState: Record<string, unknown>;
  createdAt: string;
}

interface BetStatusHistoryRow {
  id: string;
  betId: string;
  previousStatus: string | null;
  newStatus: string;
  actorUserId: string | null;
  actorEmail: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface AdminBetsResponse {
  bets: AdminBetRow[];
  summary: AdminBetsSummary;
  cashoutHistory: CashoutHistoryRow[];
  betAuditLogs: BetAuditLogRow[];
  settlementFailures: AdminBetRow[];
}

interface BetDetailsResponse {
  bet: AdminBetRow;
  statusHistory: BetStatusHistoryRow[];
  cashoutTransactions: CashoutHistoryRow[];
  auditLogs: BetAuditLogRow[];
}

type AdminBetsSubView = 'TICKETS' | 'CASHOUTS' | 'FAILURES' | 'AUDIT';

interface AdminBetsManagerProps {
  onMutated?: () => void;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function shortAbbr(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}${parts[1][1] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 3).toUpperCase() || 'FC';
}

function statusTone(status: string): string {
  switch (status) {
    case 'WON':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30';
    case 'LOST':
      return 'bg-red-500/15 text-red-700 dark:text-red-400 border border-red-500/30';
    case 'VOID':
    case 'CANCELLED':
      return 'bg-neutral-500/15 text-neutral-700 dark:text-neutral-300 border border-neutral-500/30';
    case 'CASHED_OUT':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30';
    case 'RUNNING':
      return 'bg-red-600 text-white';
    default:
      return 'bg-neutral-900/10 text-neutral-800 dark:bg-white/10 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700';
  }
}

export function AdminBetsManager({ onMutated }: AdminBetsManagerProps) {
  const [subView, setSubView] = useState<AdminBetsSubView>('TICKETS');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [betTypeFilter, setBetTypeFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [data, setData] = useState<AdminBetsResponse>({
    bets: [],
    summary: {
      totalBets: 0,
      runningCount: 0,
      wonCount: 0,
      lostCount: 0,
      voidCount: 0,
      cashedOutCount: 0,
      settlementFailuresCount: 0,
      unsettledLiabilityGhs: 0,
      openStakeGhs: 0,
      totalStakesGhs: 0,
      totalPayoutsGhs: 0,
      netGamingRevenueGhs: 0,
    },
    cashoutHistory: [],
    betAuditLogs: [],
    settlementFailures: [],
  });

  // Inspector drawer state
  const [selectedBetId, setSelectedBetId] = useState<string | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [details, setDetails] = useState<BetDetailsResponse | null>(null);

  // Audited manual settlement / correction form
  const [actionOutcome, setActionOutcome] = useState<'WON' | 'LOST' | 'VOID'>('WON');
  const [actionReason, setActionReason] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadBets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (betTypeFilter !== 'ALL') qs.set('betType', betTypeFilter);
      const res = await apiFetch<AdminBetsResponse>(`/api/admin/bets?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin bet records.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, betTypeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBets();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadBets]);

  const openInspector = useCallback(async (betId: string) => {
    setSelectedBetId(betId);
    setDetailsLoading(true);
    setDetailsError(null);
    setActionError(null);
    setActionReason('');
    try {
      const res = await apiFetch<BetDetailsResponse>(`/api/admin/bets/${betId}/details`);
      setDetails(res);
      if (res.bet.status === 'WON') setActionOutcome('LOST');
      else if (res.bet.status === 'LOST') setActionOutcome('WON');
      else setActionOutcome('WON');
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : 'Failed to load ticket inspection data.');
    } finally {
      setDetailsLoading(false);
    }
  }, []);

  const handleAuditedAction = async (e: FormEvent) => {
    e.preventDefault();
    if (!details) return;
    const trimmedReason = actionReason.trim();
    if (trimmedReason.length < 5) {
      setActionError('Enter a clear audit reason (at least 5 characters). Silent changes are blocked.');
      return;
    }

    setActionSubmitting(true);
    setActionError(null);
    try {
      const isPending = details.bet.status === 'PENDING';
      const endpoint = isPending
        ? `/api/admin/bets/${details.bet.id}/settle`
        : `/api/admin/bets/${details.bet.id}/correct`;

      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          outcome: actionOutcome,
          reason: trimmedReason,
        }),
      });

      setNotice(
        isPending
          ? `Ticket ${details.bet.reference} settled as ${actionOutcome} (audited).`
          : `Ticket ${details.bet.reference} corrected to ${actionOutcome} with full wallet & audit reconciliation.`
      );
      setActionReason('');
      await Promise.all([loadBets(), openInspector(details.bet.id)]);
      onMutated?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Manual settlement action failed.');
    } finally {
      setActionSubmitting(false);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (betTypeFilter !== 'ALL') qs.set('betType', betTypeFilter);
      const res = await fetch(`/api/admin/bets/export?${qs.toString()}`, {
        method: 'GET',
        credentials: 'include',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || `Export failed (HTTP ${res.status})`);
      }
      const csvBlob = await res.blob();
      const url = URL.createObjectURL(csvBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `strikebet-bets-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice('Exported filtered bet history to CSV.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExportingCsv(false);
    }
  };

  const { summary } = data;

  return (
    <div className="space-y-4">
      {/* Financial Revenue KPI Row: Total Stakes, Total Payouts, Net Gaming Revenue */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-neutral-500">
            Total Stakes
          </div>
          <div className="mt-1 font-display text-2xl font-black tabular-nums text-neutral-900 dark:text-white">
            {formatGhs(summary.totalStakesGhs)}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">
            Across {summary.totalBets - summary.voidCount} active &amp; settled tickets
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-neutral-500">
            Total Payouts
          </div>
          <div className="mt-1 font-display text-2xl font-black tabular-nums text-amber-600 dark:text-amber-400">
            {formatGhs(summary.totalPayoutsGhs)}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">
            Won tickets &amp; Cash-Out settlements
          </div>
        </div>

        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-4 shadow-sm dark:border-emerald-500/30 dark:bg-emerald-950/20">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Net Gaming Revenue (NGR)
          </div>
          <div
            className={`mt-1 font-display text-2xl font-black tabular-nums ${
              summary.netGamingRevenueGhs >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {summary.netGamingRevenueGhs >= 0 ? '+' : ''}
            {formatGhs(summary.netGamingRevenueGhs)}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">
            Total stakes minus settled payouts
          </div>
        </div>
      </div>
      {/* Top KPI Liability & Monitoring Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            Running Tickets
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
            {summary.runningCount}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-neutral-500">
            Stake {formatGhs(summary.openStakeGhs)}
          </div>
        </div>

        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3.5 shadow-sm dark:border-red-500/30 dark:bg-red-950/20">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
            Unsettled Liability
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
            {formatGhs(summary.unsettledLiabilityGhs)}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">Max open exposure</div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Won Tickets
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary.wonCount}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">Settled winners</div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
            Lost / Void
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
            {summary.lostCount}{' '}
            <span className="text-base font-normal text-neutral-400">/ {summary.voidCount}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">Lost & refunded</div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Cashed Out
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {summary.cashedOutCount}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">Early settlements</div>
        </div>

        <button
          type="button"
          onClick={() => setSubView('FAILURES')}
          className={`rounded-xl border p-3.5 text-left shadow-sm transition-colors ${
            summary.settlementFailuresCount > 0
              ? 'border-red-500 bg-red-600/10 hover:bg-red-600/15'
              : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#121216]'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            Settlement Failures
          </div>
          <div
            className={`mt-1 font-display text-2xl font-bold tabular-nums ${
              summary.settlementFailuresCount > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-neutral-900 dark:text-white'
            }`}
          >
            {summary.settlementFailuresCount}
          </div>
          <div className="mt-0.5 text-[11px] text-neutral-500">Click to investigate</div>
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            aria-label="Dismiss notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-400">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Navigation Tabs + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-3 dark:border-neutral-800">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['TICKETS', `All Tickets (${summary.totalBets})`, Ticket],
              ['CASHOUTS', `Cash-Out History (${data.cashoutHistory.length})`, Banknote],
              ['FAILURES', `Settlement Failures (${summary.settlementFailuresCount})`, ShieldAlert],
              ['AUDIT', `Bet Audit Log (${data.betAuditLogs.length})`, FileText],
            ] as const
          ).map(([key, label, Icon]) => {
            const active = subView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSubView(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-red-600 text-white'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-[#1A1A20] dark:text-neutral-300 dark:hover:bg-[#24242C]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={exportingCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B0D10] px-3 py-2 text-xs font-bold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-[#0B0D10] dark:hover:bg-neutral-200"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingCsv ? 'Exporting...' : 'Export CSV'}
          </button>

          <button
            type="button"
            onClick={() => void loadBets()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-[#121216] dark:text-neutral-200 dark:hover:bg-[#1A1A20]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-view 1: All Tickets with Search & Filters */}
      {subView === 'TICKETS' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
            <div className="relative sm:col-span-6">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Ticket ID, Booking Code, customer name, email, or account ID..."
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-white"
              />
            </div>

            <div className="sm:col-span-3">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by ticket status"
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Running / Open</option>
                <option value="WON">Won</option>
                <option value="LOST">Lost</option>
                <option value="VOID">Void / Cancelled</option>
                <option value="CASHED_OUT">Cashed Out</option>
                <option value="FAILED">Settlement Errors</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <select
                value={betTypeFilter}
                onChange={(e) => setBetTypeFilter(e.target.value)}
                aria-label="Filter by bet type"
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-white"
              >
                <option value="ALL">All Bet Types</option>
                <option value="SINGLE">Single</option>
                <option value="MULTIPLE">Multiple / Accumulator</option>
                <option value="SYSTEM">System Bet</option>
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] uppercase tracking-wider text-neutral-500 dark:border-neutral-800 dark:bg-[#0E0E12]">
                  <tr>
                    <th className="px-4 py-3">Ticket / Placed</th>
                    <th className="px-3 py-3">Customer</th>
                    <th className="px-3 py-3">Type / Legs</th>
                    <th className="px-3 py-3 text-right">Stake @ Odds</th>
                    <th className="px-3 py-3 text-right">Potential / Payout</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Inspect & Settle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {loading && data.bets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-neutral-500">
                        Loading sportsbook tickets...
                      </td>
                    </tr>
                  ) : data.bets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-neutral-500">
                        No tickets match your current search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    data.bets.map((b) => {
                      const payoutValue =
                        b.status === 'PENDING'
                          ? b.potentialWinGhs
                          : b.actualPayoutGhs ??
                            (b.status === 'WON'
                              ? b.potentialWinGhs
                              : b.status === 'CASHED_OUT'
                                ? b.cashedOutAmountGhs ?? 0
                                : b.status === 'VOID' || b.status === 'CANCELLED'
                                  ? b.stakeGhs
                                  : 0);

                      return (
                        <tr
                          key={b.id}
                          className="hover:bg-neutral-50/70 dark:hover:bg-white/[0.02]"
                        >
                          <td className="px-4 py-3">
                            <div className="font-mono font-semibold text-neutral-900 dark:text-white">
                              {b.reference}
                            </div>
                            <div className="mt-0.5 text-[11px] text-neutral-500">
                              {formatDateTime(b.createdAt)}
                              {b.bookingCode ? ` · Code ${b.bookingCode}` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-medium text-neutral-900 dark:text-neutral-100">
                              {b.userName}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              {b.userEmail} {b.userAccountId ? `(${b.userAccountId})` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-semibold text-neutral-800 dark:text-neutral-200">
                              {b.betType === 'SYSTEM'
                                ? `System · ${getSystemBetName(b.systemType)} (${b.selections.length})`
                                : b.betType === 'MULTIPLE'
                                  ? `Multiple (${b.selections.length})`
                                  : 'Single'}
                            </div>
                            <div className="mt-0.5 max-w-[220px] truncate text-[11px] text-neutral-500">
                              {b.selections[0]?.matchLabel ?? '—'}
                              {b.selections.length > 1
                                ? ` +${b.selections.length - 1} more`
                                : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-neutral-900 dark:text-white">
                              {formatGhs(b.stakeGhs)}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              @ {b.combinedOdds.toFixed(2)}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            <div
                              className={`font-semibold ${
                                b.status === 'WON'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : b.status === 'LOST'
                                    ? 'text-red-600 dark:text-red-400'
                                    : b.status === 'CASHED_OUT'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-neutral-900 dark:text-white'
                              }`}
                            >
                              {formatGhs(payoutValue)}
                            </div>
                            <div className="text-[10px] uppercase text-neutral-500">
                              {b.status === 'PENDING' ? 'Potential' : 'Settled'}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusTone(
                                b.status
                              )}`}
                            >
                              {b.status === 'PENDING'
                                ? b.openBucket === 'LIVE'
                                  ? 'LIVE'
                                  : 'OPEN'
                                : b.status.replace('_', ' ')}
                            </span>
                            {b.settlementError && (
                              <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-red-600 dark:text-red-400">
                                <AlertTriangle className="h-3 w-3" />
                                Error flagged
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void openInspector(b.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-600 dark:bg-white dark:text-neutral-900 dark:hover:bg-red-600 dark:hover:text-white"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Sub-view 2: Cash-Out History */}
      {subView === 'CASHOUTS' && (
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] uppercase tracking-wider text-neutral-500 dark:border-neutral-800 dark:bg-[#0E0E12]">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-3 py-3">Ticket Ref</th>
                  <th className="px-3 py-3">Customer</th>
                  <th className="px-3 py-3">Mode</th>
                  <th className="px-3 py-3 text-right">Cashed Out</th>
                  <th className="px-3 py-3 text-right">Max Quote</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Ticket</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {data.cashoutHistory.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-neutral-500">
                      No cash-out transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.cashoutHistory.map((co) => (
                    <tr key={co.id}>
                      <td className="px-4 py-3 text-neutral-500">{formatDateTime(co.createdAt)}</td>
                      <td className="px-3 py-3 font-mono font-semibold">{co.betReference}</td>
                      <td className="px-3 py-3">{co.userEmail}</td>
                      <td className="px-3 py-3 font-semibold">
                        {co.isPartial ? 'Partial Cash-Out' : 'Full Cash-Out'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatGhs(co.amountGhs)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-neutral-500">
                        {formatGhs(co.maxQuotePesewas / 100)}
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                          {co.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openInspector(co.betId)}
                          className="font-semibold text-red-600 hover:underline dark:text-red-400"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-view 3: Settlement Failures */}
      {subView === 'FAILURES' && (
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          {data.settlementFailures.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-500" />
              <div className="text-sm font-bold text-neutral-900 dark:text-white">
                Zero Settlement Failures
              </div>
              <p className="max-w-md text-xs text-neutral-500">
                All automated and manual ticket settlements completed without discrepancies. Any
                future settlement exception will appear here immediately for audited intervention.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {data.settlementFailures.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-neutral-900 dark:text-white">
                        {b.reference}
                      </span>
                      <span className="text-xs text-neutral-500">{b.userEmail}</span>
                      <span className="font-mono text-xs font-semibold tabular-nums">
                        Stake {formatGhs(b.stakeGhs)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{b.settlementError}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openInspector(b.id)}
                    className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    Investigate & Resolve
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-view 4: Audited Bet Log */}
      {subView === 'AUDIT' && (
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] uppercase tracking-wider text-neutral-500 dark:border-neutral-800 dark:bg-[#0E0E12]">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-3 py-3">Ticket</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Actor</th>
                  <th className="px-3 py-3">Audit Reason</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {data.betAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-neutral-500">
                      No bet audit entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.betAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-3 text-neutral-500">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-3 font-mono font-semibold">{log.betReference}</td>
                      <td className="px-3 py-3">
                        <span className="inline-flex rounded bg-neutral-900/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase dark:bg-white/10">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium">{log.actorEmail ?? 'System'}</div>
                        {log.actorRole && (
                          <div className="text-[10px] uppercase text-neutral-500">
                            {log.actorRole}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 max-w-xs text-neutral-700 dark:text-neutral-300">
                        {log.reason ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openInspector(log.betId)}
                          className="font-semibold text-red-600 hover:underline dark:text-red-400"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ticket Inspector & Audited Dispute Correction Modal */}
      {selectedBetId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Inspect ticket"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-neutral-200 bg-[#0A0A0C] px-5 py-4 text-white dark:border-neutral-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold">
                    {details?.bet.reference ?? selectedBetId}
                  </span>
                  {details?.bet && (
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${statusTone(
                        details.bet.status
                      )}`}
                    >
                      {details.bet.status.replace('_', ' ')}
                    </span>
                  )}
                </div>
                {details?.bet && (
                  <p className="mt-0.5 text-xs text-neutral-400">
                    {details.bet.userName} · {details.bet.userEmail}
                    {details.bet.userAccountId ? ` · ID ${details.bet.userAccountId}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedBetId(null);
                  setDetails(null);
                }}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
                aria-label="Close ticket inspector"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {detailsLoading ? (
                <div className="py-12 text-center text-neutral-500">
                  Loading ticket details, legs, and audit trail...
                </div>
              ) : detailsError || !details ? (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-600 dark:text-red-400">
                  {detailsError ?? 'Unable to load ticket details.'}
                </div>
              ) : (
                <>
                  {/* Monetary Summary Grid */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[10px] uppercase text-neutral-500">Stake</div>
                      <div className="mt-1 font-mono text-sm font-bold tabular-nums">
                        {formatGhs(details.bet.stakeGhs)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[10px] uppercase text-neutral-500">Total Odds</div>
                      <div className="mt-1 font-mono text-sm font-bold tabular-nums">
                        {details.bet.combinedOdds.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[10px] uppercase text-neutral-500">
                        {details.bet.status === 'PENDING' ? 'Potential Payout' : 'Actual Payout'}
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatGhs(
                          details.bet.status === 'PENDING'
                            ? details.bet.potentialWinGhs
                            : details.bet.actualPayoutGhs ?? 0
                        )}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[10px] uppercase text-neutral-500">Placed / Settled</div>
                      <div className="mt-1 text-[11px] font-medium">
                        {formatDateTime(details.bet.createdAt)}
                      </div>
                      {details.bet.settledAt && (
                        <div className="text-[10px] text-neutral-500">
                          Settled {formatDateTime(details.bet.settledAt)}
                        </div>
                      )}
                    </div>
                  </div>

                  {details.bet.voidReason && (
                    <div className="rounded-xl border border-neutral-300 bg-neutral-100 p-3 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">
                      <span className="font-bold uppercase text-[10px]">Void Reason: </span>
                      {details.bet.voidReason}
                    </div>
                  )}

                  {details.bet.settlementError && (
                    <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-red-700 dark:text-red-300">
                      <span className="font-bold uppercase text-[10px]">Settlement Error: </span>
                      {details.bet.settlementError}
                    </div>
                  )}

                  {/* Individual Selections */}
                  <div>
                    <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                      Individual Selections ({details.bet.selections.length})
                    </h4>
                    <div className="divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                      {details.bet.selections.map((sel, selIdx) => {
                        const homeName =
                          sel.homeTeam || sel.matchLabel.split(' vs ')[0] || 'Home';
                        const awayName =
                          sel.awayTeam || sel.matchLabel.split(' vs ')[1] || 'Away';
                        const scoreLabel =
                          sel.finalScore ||
                          (typeof sel.homeScore === 'number' && typeof sel.awayScore === 'number'
                            ? `${sel.homeScore} - ${sel.awayScore}`
                            : null);
                        return (
                          <div
                            key={`${sel.fixtureId}-${sel.selectionKey}-${selIdx}`}
                            className="flex flex-wrap items-center justify-between gap-3 p-3"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="text-[10px] font-medium uppercase text-neutral-500">
                                {sel.leagueName}
                                {sel.kickoffAt ? ` · ${formatDateTime(sel.kickoffAt)}` : ''}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 font-semibold text-neutral-900 dark:text-white">
                                <span className="inline-flex items-center gap-1.5">
                                  <TeamCrest
                                    name={homeName}
                                    shortName={shortAbbr(homeName)}
                                    primaryColor={sel.homePrimaryColor ?? '#DC2626'}
                                    secondaryColor={sel.homeSecondaryColor ?? '#111827'}
                                    logoUrl={sel.homeTeamLogo}
                                    size={18}
                                  />
                                  {homeName}
                                </span>
                                <span className="text-neutral-400">vs</span>
                                <span className="inline-flex items-center gap-1.5">
                                  <TeamCrest
                                    name={awayName}
                                    shortName={shortAbbr(awayName)}
                                    primaryColor={sel.awayPrimaryColor ?? '#1F2937'}
                                    secondaryColor={sel.awaySecondaryColor ?? '#9CA3AF'}
                                    logoUrl={sel.awayTeamLogo}
                                    size={18}
                                  />
                                  {awayName}
                                </span>
                                {scoreLabel && (
                                  <span className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white dark:bg-white/10">
                                    {scoreLabel}
                                    {sel.liveMinute ? ` · ${sel.liveMinute}'` : ''}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-neutral-600 dark:text-neutral-400">
                                <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                                  {sel.marketLabel}:
                                </span>{' '}
                                {sel.selectionLabel} @{' '}
                                <span className="font-mono font-bold tabular-nums">
                                  {sel.oddsTaken.toFixed(2)}
                                </span>
                              </div>
                              {sel.voidReason && (
                                <div className="text-[10px] text-neutral-500">
                                  Void note: {sel.voidReason}
                                </div>
                              )}
                            </div>

                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${statusTone(
                                sel.displayStatus ?? sel.status
                              )}`}
                            >
                              {sel.displayStatus ?? sel.status}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Audited Manual Settlement / Dispute Correction Box */}
                  <form
                    onSubmit={handleAuditedAction}
                    className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/5 p-4 dark:bg-red-950/15"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-neutral-900 dark:text-white">
                        {details.bet.status === 'PENDING'
                          ? 'Audited Manual Settlement'
                          : 'Audited Dispute / Settlement Correction'}
                      </h4>
                      <span className="text-[10px] font-semibold uppercase text-red-600 dark:text-red-400">
                        Reason Required · Fully Logged
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-600 dark:text-neutral-400">
                      {details.bet.status === 'PENDING'
                        ? 'Settle this open ticket manually with an immutable audit reason. Wallet payouts or void refunds are calculated in integer pesewas and credited once.'
                        : 'Re-evaluate this settled ticket to resolve a verified dispute. Wallet balance difference (delta) will be reconciled automatically and recorded in the audit log.'}
                    </p>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-[10px] font-semibold uppercase text-neutral-500">
                          Target Outcome
                        </label>
                        <select
                          value={actionOutcome}
                          onChange={(e) =>
                            setActionOutcome(e.target.value as 'WON' | 'LOST' | 'VOID')
                          }
                          className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-semibold dark:border-neutral-700 dark:bg-[#0A0A0C]"
                        >
                          <option value="WON">WON (Pay Winnings)</option>
                          <option value="LOST">LOST (Zero Payout)</option>
                          <option value="VOID">VOID (Refund Stake)</option>
                        </select>
                      </div>
                      <div className="sm:col-span-8">
                        <label className="mb-1 block text-[10px] font-semibold uppercase text-neutral-500">
                          Mandatory Audit Reason (min 5 chars)
                        </label>
                        <input
                          type="text"
                          required
                          minLength={5}
                          value={actionReason}
                          onChange={(e) => setActionReason(e.target.value)}
                          placeholder="e.g. Official match report confirmed abandonment in 32nd minute"
                          className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs dark:border-neutral-700 dark:bg-[#0A0A0C]"
                        />
                      </div>
                    </div>

                    {actionError && (
                      <div className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        <XCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{actionError}</span>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={actionSubmitting}
                        className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {actionSubmitting
                          ? 'Applying Audited Update...'
                          : details.bet.status === 'PENDING'
                            ? `Confirm Settle as ${actionOutcome}`
                            : `Apply Correction to ${actionOutcome}`}
                      </button>
                    </div>
                  </form>

                  {/* Status History & Audit Timeline */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                        <Clock className="h-3.5 w-3.5" />
                        Status Timeline ({details.statusHistory.length})
                      </h4>
                      <div className="space-y-2 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                        {details.statusHistory.length === 0 ? (
                          <div className="text-neutral-500">No status transitions logged yet.</div>
                        ) : (
                          details.statusHistory.map((h) => (
                            <div
                              key={h.id}
                              className="border-b border-neutral-100 pb-2 last:border-b-0 last:pb-0 dark:border-neutral-800/70"
                            >
                              <div className="flex items-center justify-between gap-2 font-semibold">
                                <span>
                                  {h.previousStatus ? `${h.previousStatus} → ` : ''}
                                  {h.newStatus}
                                </span>
                                <span className="text-[10px] font-normal text-neutral-500">
                                  {formatDateTime(h.createdAt)}
                                </span>
                              </div>
                              {h.reason && (
                                <div className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                                  {h.reason}
                                </div>
                              )}
                              {h.actorEmail && (
                                <div className="text-[10px] text-neutral-500">
                                  By {h.actorEmail}
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div>
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                        <History className="h-3.5 w-3.5" />
                        Audit Trail ({details.auditLogs.length})
                      </h4>
                      <div className="space-y-2 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                        {details.auditLogs.length === 0 ? (
                          <div className="text-neutral-500">No audit logs for this ticket yet.</div>
                        ) : (
                          details.auditLogs.map((a) => (
                            <div
                              key={a.id}
                              className="border-b border-neutral-100 pb-2 last:border-b-0 last:pb-0 dark:border-neutral-800/70"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-bold uppercase">
                                  {a.action}
                                </span>
                                <span className="text-[10px] text-neutral-500">
                                  {formatDateTime(a.createdAt)}
                                </span>
                              </div>
                              {a.reason && (
                                <div className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                                  {a.reason}
                                </div>
                              )}
                              <div className="text-[10px] text-neutral-500">
                                {a.actorEmail ?? 'System'}
                                {a.actorRole ? ` (${a.actorRole})` : ''}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
