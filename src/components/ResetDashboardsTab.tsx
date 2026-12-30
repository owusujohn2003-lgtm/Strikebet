import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Wallet } from '../types';

export interface ResetSubAdminOption {
  userId: string;
  fullName: string;
  email: string;
  referralCode: string;
  referredUsersCount: number;
  salesGhs: number;
  commissionGhs: number;
  salesResetAt?: string | null;
}

interface ResetDashboardsTabProps {
  mode?: 'ALL' | 'SINGLE_SUB_ADMIN';
  metrics: {
    totalNetworkSalesGhs: number;
    businessShareGhs: number;
    commissionOwedGhs: number;
    outstandingGhs: number;
    customersCount: number;
  };
  counts: {
    bets: number;
    deposits: number;
    withdrawals: number;
    openTickets: number;
    webhooks: number;
    subAdmins: number;
  };
  subAdmins: ResetSubAdminOption[];
  onResetComplete: (payload: {
    message: string;
    ownerWallet?: Wallet;
  }) => Promise<void> | void;
}

interface ResetApiResponse {
  ok: boolean;
  scope: 'ALL' | 'SUB_ADMIN';
  salesOnly?: boolean;
  salesResetAt?: string | null;
  subAdminId: string | null;
  targetLabel: string;
  cleared: {
    bets: number;
    betHistory: number;
    bookingCodes: number;
    deposits: number;
    withdrawals: number;
    commissions: number;
    transactions: number;
    walletsReset: number;
    supportTickets: number;
    webhooks: number;
    notifications: number;
    customersRemoved: number;
    salesClearedGhs?: number;
  };
  ownerWallet?: Wallet;
  message: string;
}

function formatCedi(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `₵${num.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ResetDashboardsTab({
  mode = 'ALL',
  metrics,
  counts,
  subAdmins,
  onResetComplete,
}: ResetDashboardsTabProps) {
  const isSingleSubAdminMode = mode === 'SINGLE_SUB_ADMIN';
  const [scope, setScope] = useState<'ALL' | 'SUB_ADMIN'>(
    isSingleSubAdminMode ? 'SUB_ADMIN' : 'ALL'
  );
  const [selectedSubAdminId, setSelectedSubAdminId] = useState<string>(
    subAdmins[0]?.userId ?? ''
  );
  const [clearBetsAndBookings, setClearBetsAndBookings] = useState(true);
  const [clearFinancialsAndCommissions, setClearFinancialsAndCommissions] = useState(true);
  const [resetWallets, setResetWallets] = useState(true);
  const [clearLogsAndSupport, setClearLogsAndSupport] = useState(true);
  const [clearNonAdminCustomers, setClearNonAdminCustomers] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ResetApiResponse | null>(null);

  const effectiveScope: 'ALL' | 'SUB_ADMIN' = isSingleSubAdminMode ? 'SUB_ADMIN' : scope;
  const isSalesOnlySubAdmin = effectiveScope === 'SUB_ADMIN';

  const selectedSubAdmin = useMemo(
    () => subAdmins.find((s) => s.userId === selectedSubAdminId) ?? null,
    [subAdmins, selectedSubAdminId]
  );

  const hasAnyOptionSelected =
    isSalesOnlySubAdmin ||
    clearBetsAndBookings ||
    clearFinancialsAndCommissions ||
    resetWallets ||
    clearLogsAndSupport ||
    clearNonAdminCustomers;

  const canSubmit =
    !submitting &&
    hasAnyOptionSelected &&
    confirmText.trim().toUpperCase() === 'RESET' &&
    (effectiveScope === 'ALL' || Boolean(selectedSubAdminId));

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<ResetApiResponse>('/api/admin/reset-dashboards', {
        method: 'POST',
        body: JSON.stringify({
          scope: effectiveScope,
          subAdminId: isSalesOnlySubAdmin ? selectedSubAdminId : undefined,
          clearBetsAndBookings: isSalesOnlySubAdmin ? false : clearBetsAndBookings,
          clearFinancialsAndCommissions: isSalesOnlySubAdmin ? true : clearFinancialsAndCommissions,
          resetWallets: isSalesOnlySubAdmin ? false : resetWallets,
          clearLogsAndSupport: isSalesOnlySubAdmin ? false : clearLogsAndSupport,
          clearNonAdminCustomers: isSalesOnlySubAdmin ? false : clearNonAdminCustomers,
          confirmText: confirmText.trim(),
        }),
      });
      setLastResult(res);
      setConfirmText('');
      await onResetComplete({
        message: res.message,
        ownerWallet: res.ownerWallet,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to clear and refresh dashboards right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Summary Card */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <RotateCcw className="h-4.5 w-4.5 text-[#E41827]" />
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                {isSingleSubAdminMode
                  ? 'Clear a Particular Sub-Admin Sales'
                  : 'Clear & Refresh Dashboards'}
              </h2>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {isSingleSubAdminMode
                ? 'Choose any individual Sub-Admin below to clear only the sales and commissions they have done back to ₵0.00 so they can start a fresh cycle. Every user’s bet history (won, running, cashed out, lost, and void tickets) and wallet balance remain completely intact.'
                : 'Reset operational metrics, sales charts, bets, deposits, withdrawals, commissions, and wallet totals back to 0 for both the Main Admin and every Sub-Admin dashboard. Selecting a single Sub-Admin clears only their sales while keeping all user bet history intact.'}
            </p>
          </div>
          <div className="text-right text-xs text-neutral-500 dark:text-neutral-400">
            <span>Owner control</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">{counts.subAdmins} sub-admins</span>
          </div>
        </div>

        {/* Live Current Figures Grid */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Network Sales', value: formatCedi(metrics.totalNetworkSalesGhs) },
            { label: 'Commissions Owed', value: formatCedi(metrics.commissionOwedGhs) },
            { label: 'Bets Recorded', value: String(counts.bets) },
            { label: 'Deposits', value: String(counts.deposits) },
            { label: 'Withdrawals', value: String(counts.withdrawals) },
            { label: 'Customers', value: String(metrics.customersCount) },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-800 dark:bg-[#17181E]"
            >
              <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                {item.label}
              </p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                {item.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      )}

      {lastResult && (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                {lastResult.message}
              </p>
              {lastResult.salesOnly ? (
                <p className="font-mono text-[11px] tabular-nums text-emerald-800/90 dark:text-emerald-300/90">
                  Sales cleared: {formatCedi(lastResult.cleared.salesClearedGhs ?? 0)} ·
                  Commissions cleared: {lastResult.cleared.commissions} · User bets &amp; bet
                  history preserved intact
                </p>
              ) : (
                <p className="font-mono text-[11px] tabular-nums text-emerald-800/90 dark:text-emerald-300/90">
                  Bets cleared: {lastResult.cleared.bets} · Booking codes:{' '}
                  {lastResult.cleared.bookingCodes} · Deposits: {lastResult.cleared.deposits} ·
                  Withdrawals: {lastResult.cleared.withdrawals} · Commissions:{' '}
                  {lastResult.cleared.commissions} · Wallets reset to ₵0.00:{' '}
                  {lastResult.cleared.walletsReset} · Tickets: {lastResult.cleared.supportTickets}
                  {lastResult.cleared.customersRemoved > 0
                    ? ` · Customers removed: ${lastResult.cleared.customersRemoved}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Main Reset Form */}
      <form
        onSubmit={handleReset}
        className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]"
      >
        {/* 1. Target Scope */}
        <div className="space-y-2.5">
          <label className="block text-xs font-bold text-neutral-900 dark:text-white">
            {isSingleSubAdminMode
              ? '1. Select the Sub-Admin Whose Sales to Clear'
              : '1. Select Dashboard Scope'}
          </label>
          {!isSingleSubAdminMode && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setScope('ALL')}
                className={`flex flex-col items-start rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  scope === 'ALL'
                    ? 'border-[#E41827] bg-red-50/70 text-neutral-900 dark:bg-red-950/30 dark:text-white'
                    : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#17181E] dark:text-neutral-300'
                }`}
              >
                <span className="text-xs font-bold">
                  All Dashboards (Main Admin + Every Sub-Admin)
                </span>
                <span className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                  Clears the Main Admin and every Sub-Admin dashboard together so the whole platform
                  starts from 0.
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setScope('SUB_ADMIN');
                  if (!selectedSubAdminId && subAdmins.length > 0) {
                    setSelectedSubAdminId(subAdmins[0].userId);
                  }
                }}
                className={`flex flex-col items-start rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  scope === 'SUB_ADMIN'
                    ? 'border-[#E41827] bg-red-50/70 text-neutral-900 dark:bg-red-950/30 dark:text-white'
                    : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#17181E] dark:text-neutral-300'
                }`}
              >
                <span className="text-xs font-bold">Single Sub-Admin Sales Only</span>
                <span className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                  Clears only that Sub-Admin&apos;s sales and commissions back to ₵0.00 while
                  keeping all user bet history intact.
                </span>
              </button>
            </div>
          )}

          {isSalesOnlySubAdmin && (
            <div className="pt-1">
              {subAdmins.length === 0 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  No Sub-Admin accounts found yet. Create a Sub-Admin under the Sub-Admins tab first.
                </p>
              ) : isSingleSubAdminMode ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {subAdmins.map((sa) => {
                      const active = selectedSubAdminId === sa.userId;
                      return (
                        <button
                          key={sa.userId}
                          type="button"
                          onClick={() => setSelectedSubAdminId(sa.userId)}
                          className={`flex flex-col items-start rounded-xl border px-3.5 py-3 text-left transition-colors ${
                            active
                              ? 'border-[#E41827] bg-red-50/70 text-neutral-900 dark:bg-red-950/30 dark:text-white'
                              : 'border-neutral-200 bg-neutral-50/60 text-neutral-700 hover:bg-neutral-100/70 dark:border-neutral-800 dark:bg-[#17181E] dark:text-neutral-300'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold">{sa.fullName}</span>
                            <span className="shrink-0 font-mono text-[11px] font-semibold text-[#E41827]">
                              {sa.referralCode}
                            </span>
                          </div>
                          <span className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                            {sa.email}
                          </span>
                          <div className="mt-2 grid w-full grid-cols-3 gap-2 border-t border-neutral-200/70 pt-2 font-mono text-[11px] tabular-nums dark:border-neutral-700/70">
                            <div>
                              <span className="block text-[10px] font-sans text-neutral-500">
                                Sales
                              </span>
                              <span className="font-bold text-neutral-900 dark:text-white">
                                {formatCedi(sa.salesGhs)}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10px] font-sans text-neutral-500">
                                Commission
                              </span>
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                {formatCedi(sa.commissionGhs)}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="block text-[10px] font-sans text-neutral-500">
                                Players
                              </span>
                              <span className="font-bold text-neutral-900 dark:text-white">
                                {sa.referredUsersCount}
                              </span>
                            </div>
                          </div>
                          {sa.salesResetAt && (
                            <span className="mt-1.5 text-[10px] text-neutral-500 dark:text-neutral-400">
                              Last cleared:{' '}
                              {new Date(sa.salesResetAt).toLocaleString('en-GH', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {selectedSubAdmin && (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Selected:{' '}
                      <strong className="text-neutral-900 dark:text-white">
                        {selectedSubAdmin.fullName}
                      </strong>{' '}
                      ({selectedSubAdmin.email}) · Code{' '}
                      <span className="font-mono">{selectedSubAdmin.referralCode}</span>. Current
                      sales: <strong className="font-mono">{formatCedi(selectedSubAdmin.salesGhs)}</strong>
                      .
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="reset-subadmin-select"
                    className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400"
                  >
                    Choose Sub-Admin Account
                  </label>
                  <select
                    id="reset-subadmin-select"
                    value={selectedSubAdminId}
                    onChange={(e) => setSelectedSubAdminId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
                  >
                    {subAdmins.map((sa) => (
                      <option key={sa.userId} value={sa.userId}>
                        {sa.fullName} ({sa.email}) · Code {sa.referralCode} · Sales{' '}
                        {formatCedi(sa.salesGhs)} · Commission {formatCedi(sa.commissionGhs)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 2. Data Categories to Clear */}
        {isSalesOnlySubAdmin ? (
          <div className="space-y-2.5 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <span className="block text-xs font-bold text-neutral-900 dark:text-white">
              2. Sales-Only Reset Guarantee
            </span>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-xl border border-red-200/80 bg-red-50/50 p-3.5 dark:border-red-900/40 dark:bg-red-950/20">
                <p className="text-xs font-bold text-red-900 dark:text-red-200">
                  Cleared Back to ₵0.00
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-red-800/90 dark:text-red-300/90">
                  Clears only this Sub-Admin&apos;s Network Sales total, 30-day sales chart,
                  daily/weekly/monthly sales figures, and commission totals so they start a fresh
                  sales period from 0.
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Kept 100% Intact
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-emerald-800/90 dark:text-emerald-300/90">
                  Every user&apos;s <strong>Bet History</strong> (won tickets, running tickets,
                  cashed-out tickets, lost tickets, and void tickets), open bets, wallet balances,
                  and player/sub-admin accounts remain untouched.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-neutral-900 dark:text-white">
                2. What to Reset to 0
              </span>
              <button
                type="button"
                onClick={() => {
                  setClearBetsAndBookings(true);
                  setClearFinancialsAndCommissions(true);
                  setResetWallets(true);
                  setClearLogsAndSupport(true);
                  setClearNonAdminCustomers(true);
                }}
                className="text-[11px] font-semibold text-[#E41827] hover:underline"
              >
                Select everything (100% clean slate)
              </button>
            </div>

            <div className="space-y-2">
              {[
                {
                  id: 'opt-bets',
                  checked: clearBetsAndBookings,
                  onChange: setClearBetsAndBookings,
                  title: 'Bets, Bet History & Booking Codes',
                  desc: 'Clears open & settled bets, bet selections, bet history, cashout requests, and booking codes (resets stakes, payouts, and GGR to ₵0.00).',
                },
                {
                  id: 'opt-fin',
                  checked: clearFinancialsAndCommissions,
                  onChange: setClearFinancialsAndCommissions,
                  title: 'Deposits, Withdrawals, Commissions & Ledger',
                  desc: 'Clears all deposits, withdrawal requests, agent/business commission entries, manual credit records, and transaction history (resets Network Sales & 30-day chart to ₵0.00).',
                },
                {
                  id: 'opt-wallets',
                  checked: resetWallets,
                  onChange: setResetWallets,
                  title: 'Wallet Balances & Lifetime Totals (GHS 0.00)',
                  desc: 'Sets available balance, pending balance, total deposits, withdrawals, stakes, and winnings to ₵0.00 for all accounts in scope.',
                },
                {
                  id: 'opt-logs',
                  checked: clearLogsAndSupport,
                  onChange: setClearLogsAndSupport,
                  title: 'Support Tickets, Webhooks, Notifications & Old Audit Logs',
                  desc: 'Clears open/closed support tickets, payment webhook logs, notifications, and prior audit trail records (a single fresh reset log entry is kept).',
                },
                {
                  id: 'opt-customers',
                  checked: clearNonAdminCustomers,
                  onChange: setClearNonAdminCustomers,
                  title: 'Remove Non-Admin Customer Accounts (Resets Customers Count to 0)',
                  desc: 'Deletes regular player accounts in scope so Customers count starts at 0. Main Admin and all Sub-Admin login accounts are always preserved.',
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  htmlFor={opt.id}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 py-2.5 transition-colors hover:bg-neutral-100/70 dark:border-neutral-800 dark:bg-[#17181E] dark:hover:bg-[#1D1F27]"
                >
                  <input
                    id={opt.id}
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.onChange(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#E41827]"
                  />
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-neutral-900 dark:text-white">
                      {opt.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                      {opt.desc}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* 3. Permanent Action Confirmation */}
        <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 dark:border-amber-700/40 dark:bg-amber-950/25 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="leading-relaxed">
              {isSalesOnlySubAdmin
                ? 'This resets only the selected Sub-Admin’s sales and commission figures to ₵0.00 so they can start fresh. All player bets, bet history (won, running, lost, and void tickets), and balances remain completely intact.'
                : 'This permanently clears the selected records from PostgreSQL and refreshes every dashboard view back to 0. Platform settings, odds markets, published games, and Main Admin / Sub-Admin login credentials are preserved.'}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1.5">
              <label
                htmlFor="reset-confirm-input"
                className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300"
              >
                Type <span className="font-mono font-bold text-[#E41827]">RESET</span> to confirm
              </label>
              <input
                id="reset-confirm-input"
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Type RESET"
                autoComplete="off"
                className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-xs font-bold uppercase tracking-wider text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#E41827] px-5 text-xs font-bold text-white transition-colors hover:bg-[#C81220] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ShieldAlert className="h-4 w-4" />
              {submitting
                ? 'Clearing...'
                : isSalesOnlySubAdmin
                  ? 'Clear Sub-Admin Sales to ₵0.00'
                  : 'Clear & Refresh Dashboards'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
