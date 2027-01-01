import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import type {
  FinancialReconciliationSummary,
  FinancialSecurityAlert,
  LedgerTransaction,
} from '../types';

interface AuditRow {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: string;
  createdAt: string;
}

const TX_TYPE_FILTERS = [
  ['ALL', 'All Categories'],
  ['DEPOSIT', 'Deposits'],
  ['WITHDRAWAL_HOLD', 'Withdrawal Holds'],
  ['WITHDRAWAL_PAID', 'Withdrawals Paid'],
  ['BET_STAKE', 'Bet Stakes'],
  ['BET_WIN', 'Winning Payouts'],
  ['BET_CASHOUT', 'Cash Outs'],
  ['BET_REFUND', 'Void Refunds'],
  ['ADMIN_ADJUSTMENT', 'Admin Adjustments'],
  ['PROMOTIONAL_CREDIT', 'Promo Credits'],
  ['REVERSAL', 'Reversals'],
] as const;

function severityBadge(severity: FinancialSecurityAlert['severity']) {
  if (severity === 'CRITICAL') {
    return 'bg-[#E41827] text-white';
  }
  if (severity === 'HIGH') {
    return 'bg-orange-600 text-white';
  }
  if (severity === 'MEDIUM') {
    return 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40';
  }
  return 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300';
}

export function FinancialReconciliationTab() {
  const [summary, setSummary] = useState<FinancialReconciliationSummary | null>(null);
  const [ledger, setLedger] = useState<LedgerTransaction[]>([]);
  const [alerts, setAlerts] = useState<FinancialSecurityAlert[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [txTypeFilter, setTxTypeFilter] = useState<string>('ALL');
  const [txSearch, setTxSearch] = useState('');
  const [alertFilter, setAlertFilter] = useState<'OPEN' | 'ALL'>('OPEN');
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadReconciliation(type = txTypeFilter, q = txSearch) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (type !== 'ALL') params.set('type', type);
      if (q.trim()) params.set('q', q.trim());
      const res = await apiFetch<{
        summary: FinancialReconciliationSummary;
        ledgerEntries: LedgerTransaction[];
        securityAlerts: FinancialSecurityAlert[];
        financialAuditLogs: AuditRow[];
      }>(`/api/admin/financial/reconciliation?${params.toString()}`);
      setSummary(res.summary);
      setLedger(res.ledgerEntries ?? []);
      setAlerts(res.securityAlerts ?? []);
      setAuditLogs(res.financialAuditLogs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load financial reconciliation data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadReconciliation(txTypeFilter, txSearch);
    }, 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txTypeFilter, txSearch]);

  async function resolveAlert(alertId: string) {
    setResolvingId(alertId);
    try {
      await apiFetch(`/api/admin/security-alerts/${alertId}/resolve`, { method: 'POST' });
      await loadReconciliation(txTypeFilter, txSearch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resolve alert.');
    } finally {
      setResolvingId(null);
    }
  }

  const visibleAlerts = alerts.filter((a) => (alertFilter === 'OPEN' ? a.status === 'OPEN' : true));
  const openAlertsCount = alerts.filter((a) => a.status === 'OPEN').length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111114] text-white dark:bg-[#E41827]">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight text-neutral-900 dark:text-white">
                  FINANCIAL RECONCILIATION &amp; SECURITY ALERTS
                </h2>
                <span className="rounded bg-[#E41827]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E41827] dark:bg-[#E41827]/25 dark:text-red-300">
                  Main Admin Only
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Real-time PostgreSQL liabilities, cashflows, unreconciled checks, immutable ledger explorer, and automated fraud alerts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadReconciliation(txTypeFilter, txSearch)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E41827]" />
          <span>{error}</span>
        </div>
      )}

      {/* Reconciliation KPI Grid */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              User Wallet Liabilities
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(summary.totalUserWalletLiabilitiesGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Sub-Admin Liabilities
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(summary.totalSubAdminWalletLiabilitiesGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Total Deposits
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatGhs(summary.totalDepositsGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Total Withdrawals
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(summary.totalWithdrawalsGhs)}
            </p>
            {summary.totalPendingEscrowGhs > 0 && (
              <p className="text-[10px] text-amber-600 dark:text-amber-400">
                In Escrow: {formatGhs(summary.totalPendingEscrowGhs)}
              </p>
            )}
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Total Bet Stakes
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(summary.totalStakesGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Winning &amp; Cashout Payouts
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-[#E41827]">
              {formatGhs(summary.totalWinningPayoutsGhs + summary.totalCashoutPayoutsGhs)}
            </p>
            <p className="text-[10px] text-neutral-500">
              Wins: {formatGhs(summary.totalWinningPayoutsGhs)} · Cashouts: {formatGhs(summary.totalCashoutPayoutsGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Total Void Refunds
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(summary.totalVoidRefundsGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Net Admin Adjustments
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-neutral-900 dark:text-white">
              {summary.totalAdminAdjustmentsNetGhs >= 0 ? '+' : ''}
              {formatGhs(summary.totalAdminAdjustmentsNetGhs)}
            </p>
            <p className="text-[10px] text-neutral-500">
              +{formatGhs(summary.totalAdminAdjustmentsCreditGhs)} / −{formatGhs(summary.totalAdminAdjustmentsDebitGhs)}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-3.5 dark:border-amber-900/40 dark:bg-amber-950/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Pending Transactions
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-amber-900 dark:text-amber-200">
              {summary.pendingTransactionsCount} ({formatGhs(summary.pendingTransactionsGhs)})
            </p>
          </div>
          <div className="rounded-2xl border border-red-200 bg-red-50/50 p-3.5 dark:border-red-900/40 dark:bg-red-950/20">
            <p className="text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
              Failed Transactions
            </p>
            <p className="mt-1 font-mono text-lg font-black tabular-nums text-red-900 dark:text-red-200">
              {summary.failedTransactionsCount} ({formatGhs(summary.failedTransactionsGhs)})
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Unreconciled Transactions
            </p>
            <p
              className={`mt-1 font-mono text-lg font-black tabular-nums ${
                summary.unreconciledTransactionsCount > 0
                  ? 'text-[#E41827]'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {summary.unreconciledTransactionsCount} ({formatGhs(summary.unreconciledTransactionsGhs)})
            </p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-xs dark:border-neutral-800 dark:bg-[#121216]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Open Security Alerts
            </p>
            <p
              className={`mt-1 font-mono text-lg font-black tabular-nums ${
                openAlertsCount > 0 ? 'text-[#E41827]' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {openAlertsCount}
            </p>
          </div>
        </div>
      )}

      {/* Security Alerts Panel */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <ShieldAlert className={`h-4 w-4 ${openAlertsCount > 0 ? 'text-[#E41827]' : 'text-emerald-600'}`} />
            <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
              Automated Financial Security Alerts
            </h3>
            {openAlertsCount > 0 && (
              <span className="rounded-full bg-[#E41827] px-2 py-0.5 text-[10px] font-black text-white">
                {openAlertsCount} OPEN
              </span>
            )}
          </div>
          <div className="flex gap-1.5">
            {(['OPEN', 'ALL'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setAlertFilter(f)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  alertFilter === f
                    ? 'bg-[#111114] text-white dark:bg-[#E41827]'
                    : 'border border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'
                }`}
              >
                {f === 'OPEN' ? `Open (${openAlertsCount})` : `All (${alerts.length})`}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {visibleAlerts.length === 0 ? (
            <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              <span>No {alertFilter === 'OPEN' ? 'open' : ''} financial security alerts.</span>
            </div>
          ) : (
            visibleAlerts.slice(0, 50).map((alert) => (
              <div
                key={alert.id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${severityBadge(alert.severity)}`}>
                      {alert.severity}
                    </span>
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      {alert.alertType}
                    </span>
                    <span className="text-xs font-bold text-neutral-900 dark:text-white">
                      {alert.title}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300">{alert.details}</p>
                  <div className="flex flex-wrap gap-3 text-[10px] text-neutral-500">
                    <span>{new Date(alert.createdAt).toLocaleString()}</span>
                    {alert.userEmail && <span>Account: {alert.userEmail}</span>}
                    {alert.actorEmail && <span>Actor: {alert.actorEmail}</span>}
                    {alert.resolvedBy && (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Resolved by {alert.resolvedBy}
                      </span>
                    )}
                  </div>
                </div>
                {alert.status === 'OPEN' ? (
                  <button
                    type="button"
                    disabled={resolvingId === alert.id}
                    onClick={() => void resolveAlert(alert.id)}
                    className="shrink-0 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    {resolvingId === alert.id ? 'Resolving...' : 'Mark Resolved'}
                  </button>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> Resolved
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Permanent Immutable Financial Ledger */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
          <div>
            <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
              Permanent Financial Transaction Ledger
            </h3>
            <p className="text-[11px] text-neutral-500">
              Immutable double-entry ledger covering deposits, withdrawals, stakes, winnings, void refunds, adjustments, promos, and reversals.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Search ref, email, bet ID..."
                className="rounded-lg border border-neutral-200 bg-neutral-50 py-1.5 pl-8 pr-2.5 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181E] dark:text-white"
              />
            </div>
            <select
              value={txTypeFilter}
              onChange={(e) => setTxTypeFilter(e.target.value)}
              className="rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-xs font-semibold text-neutral-800 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181E] dark:text-white"
            >
              {TX_TYPE_FILTERS.map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-[#16161B] dark:text-neutral-400">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Reference &amp; Time</th>
                <th className="px-3 py-2.5 font-semibold">Account</th>
                <th className="px-3 py-2.5 font-semibold">Type &amp; Status</th>
                <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                <th className="px-3 py-2.5 text-right font-semibold">Prev → New</th>
                <th className="px-4 py-2.5 font-semibold">Description &amp; Links</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
                    No ledger entries match the current filter.
                  </td>
                </tr>
              ) : (
                ledger.map((tx) => {
                  const isDebit = tx.direction === 'DEBIT';
                  return (
                    <tr key={tx.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40">
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-[11px] font-bold text-neutral-900 dark:text-white">
                          {tx.reference}
                        </div>
                        <div className="text-[10px] text-neutral-500">
                          {new Date(tx.createdAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-neutral-900 dark:text-white">
                          {tx.userEmail || tx.userId}
                        </div>
                        {tx.userRole && (
                          <div className="text-[10px] text-neutral-500">{tx.userRole}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-[11px] font-bold text-neutral-800 dark:text-neutral-200">
                          {tx.type}
                        </div>
                        <span className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {tx.status || 'COMPLETED'}
                        </span>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                          isDebit ? 'text-[#E41827]' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {isDebit ? '−' : '+'}
                        {formatGhs(tx.amountGhs)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-neutral-600 dark:text-neutral-300">
                        {formatGhs(tx.balanceBeforeGhs)} → <strong>{formatGhs(tx.balanceAfterGhs)}</strong>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                        <div>{tx.description}</div>
                        {(tx.relatedBetId || tx.adminEmail) && (
                          <div className="mt-0.5 flex flex-wrap gap-2 text-[10px] text-neutral-400">
                            {tx.relatedBetId && <span>Bet: {tx.relatedBetId}</span>}
                            {tx.adminEmail && <span>Admin: {tx.adminEmail}</span>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Financial Audit Log */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
          <AlertOctagon className="h-4 w-4 text-[#CA9A04]" />
          <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
            Financial Audit Log
          </h3>
        </div>
        <div className="max-h-72 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800">
          {auditLogs.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-neutral-500">
              No financial audit entries recorded yet.
            </div>
          ) : (
            auditLogs.map((row) => (
              <div key={row.id} className="px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-neutral-900 dark:text-white">
                    {row.action}
                  </span>
                  <span className="text-[10px] text-neutral-500">
                    {row.actorEmail} · {new Date(row.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-300">{row.details}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
