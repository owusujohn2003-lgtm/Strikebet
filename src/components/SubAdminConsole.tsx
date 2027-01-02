import { useCallback, useEffect, useState } from 'react';
import { Copy, Check, Lock, MessageCircle, RefreshCw, ShieldAlert } from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import type {
  AssignedGroupWithdrawalRestriction,
  PayoutContactConfig,
  UserRole,
} from '../types';
import { PublishGamesPanel } from './PublishGamesPanel';
import { RequestPayoutTab } from './SubAdminPayoutTab';
import { WithdrawalRestrictionsTab } from './WithdrawalRestrictionsTab';

interface SubAdminData {
  subAdmin: {
    referralCode: string;
    status: string;
    platformSharePercent: number;
    agentSharePercent: number;
  };
  operator?: {
    fullName: string;
    email: string;
    referralCode: string;
  };
  stats: {
    referredUsersCount: number;
    totalBetsCount: number;
    verifiedDepositsCount?: number;
    totalSalesGhs: number;
    totalBetVolumeGhs?: number;
    salesTodayGhs?: number;
    sales7DaysGhs?: number;
    sales30DaysGhs?: number;
    totalEligibleGhs: number;
    agentCommissionGhs: number;
    paidOutGhs?: number;
    outstandingGhs?: number;
    platformShareGhs: number;
  };
  payoutContact?: PayoutContactConfig;
  assignedWithdrawalRestriction?: AssignedGroupWithdrawalRestriction | null;
  referredUsers: Array<{
    id: string;
    accountId: string;
    fullName: string;
    email: string;
    status: string;
    createdAt: string;
  }>;
  commissions: Array<{
    id: string;
    betReference: string;
    eligibleAmountGhs: number;
    platformShareGhs: number;
    agentShareGhs: number;
    status: string;
    createdAt: string;
  }>;
  deposits?: Array<{
    id: string;
    reference: string;
    amountGhs: number;
    status: string;
    verifiedAt?: string;
    createdAt: string;
    userFullName?: string;
    userEmail?: string;
    userAccountId?: string;
    agentShareGhs?: number;
    platformShareGhs?: number;
  }>;
}

export function SubAdminConsole({ currentUserRole = 'SUB_ADMIN' }: { currentUserRole?: UserRole }) {
  const [data, setData] = useState<SubAdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [autoOpenAssignedModal, setAutoOpenAssignedModal] = useState(false);
  const [activeTab, setActiveTab] = useState<
    'OVERVIEW' | 'WITHDRAWAL_RESTRICTIONS' | 'REQUEST_PAYOUT' | 'PUBLISH_GAMES'
  >('OVERVIEW');

  const loadDashboard = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const next = await apiFetch<SubAdminData>('/api/subadmin/dashboard');
      setData(next);
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load portal.');
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  // Live auto-refresh every 15 seconds while visible so assigned customer deposits appear immediately
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadDashboard(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
        {error}
      </div>
    );
  }

  if (!data) {
    return <div className="h-48 animate-pulse rounded-xl bg-neutral-200 dark:bg-[#121216]" />;
  }

  const refUrl = `${window.location.origin}/?ref=${data.subAdmin.referralCode}`;
  const paidOutGhs =
    data.stats.paidOutGhs ??
    data.commissions
      .filter((c) => c.status === 'PAID')
      .reduce((sum, c) => sum + c.agentShareGhs, 0);
  const outstandingGhs =
    data.stats.outstandingGhs ?? Math.max(0, data.stats.agentCommissionGhs - paidOutGhs);

  function copyLink() {
    navigator.clipboard?.writeText(refUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-neutral-200 pb-4 dark:border-neutral-800">
        <div>
          <h1 className="font-display text-3xl font-bold text-neutral-900 dark:text-white">
            Sub-Admin &amp; Agent Console
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Isolated account scope · Split: {data.subAdmin.agentSharePercent}% Agent /{' '}
            {data.subAdmin.platformSharePercent}% STRIKEBET Platform
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('WITHDRAWAL_RESTRICTIONS');
              setAutoOpenAssignedModal(true);
            }}
            className={`flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-extrabold text-white shadow-sm transition ${
              data.assignedWithdrawalRestriction?.active
                ? 'bg-[#111317] ring-2 ring-[#E41827] hover:bg-neutral-800'
                : 'bg-[#E41827] hover:bg-[#C61320]'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>
              {data.assignedWithdrawalRestriction?.active
                ? 'Assigned Withdrawals Restricted'
                : 'Restrict Assigned Withdrawals'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void loadDashboard(false)}
            disabled={refreshing}
            className="flex h-10 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-900 hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-700 dark:bg-[#171921] dark:text-white dark:hover:bg-neutral-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Sales
          </button>
          <button
            type="button"
            onClick={copyLink}
            className="flex h-10 items-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-semibold text-neutral-900 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#171921] dark:text-white dark:hover:bg-neutral-800"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Referral Link Copied' : `Copy ${data.subAdmin.referralCode}`}
          </button>
        </div>
      </div>

      {/* Sub-Admin Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('OVERVIEW')}
          className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'OVERVIEW'
              ? 'bg-red-600 text-white shadow-sm'
              : 'border border-neutral-200 bg-white text-neutral-700 hover:border-red-400 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
          }`}
        >
          Agent Overview &amp; Commissions
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('WITHDRAWAL_RESTRICTIONS')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'WITHDRAWAL_RESTRICTIONS'
              ? 'bg-[#E41827] text-white shadow-sm'
              : 'border border-neutral-200 bg-white text-neutral-700 hover:border-[#E41827] dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Withdrawal Restrictions
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('REQUEST_PAYOUT')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'REQUEST_PAYOUT'
              ? 'bg-[#0D9737] text-white shadow-sm'
              : 'border border-neutral-200 bg-white text-neutral-700 hover:border-[#0D9737] dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
          }`}
        >
          <MessageCircle className="h-3.5 w-3.5" />
          Request Payout
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('PUBLISH_GAMES')}
          className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
            activeTab === 'PUBLISH_GAMES'
              ? 'bg-red-600 text-white shadow-sm'
              : 'border border-neutral-200 bg-white text-neutral-700 hover:border-red-400 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
          }`}
        >
          Publish Games
        </button>
      </div>

      {activeTab === 'WITHDRAWAL_RESTRICTIONS' ? (
        <WithdrawalRestrictionsTab
          currentUserRole={currentUserRole}
          currentUserEmail={data.operator?.email}
          autoOpenAssignedGroupModal={autoOpenAssignedModal}
          onAssignedGroupModalOpened={() => setAutoOpenAssignedModal(false)}
          onAssignedGroupChanged={(policy) =>
            setData((prev) => (prev ? { ...prev, assignedWithdrawalRestriction: policy } : prev))
          }
        />
      ) : activeTab === 'PUBLISH_GAMES' ? (
        <PublishGamesPanel />
      ) : activeTab === 'REQUEST_PAYOUT' ? (
        <RequestPayoutTab
          operatorName={data.operator?.fullName || 'Sub-Admin'}
          operatorEmail={data.operator?.email || ''}
          referralCode={data.subAdmin.referralCode}
          commissionOwedGhs={data.stats.agentCommissionGhs}
          paidOutGhs={paidOutGhs}
          outstandingGhs={outstandingGhs}
          payoutContact={data.payoutContact ?? null}
        />
      ) : (
        <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[
          ['Assigned Users', String(data.stats.referredUsersCount)],
          ['Verified Deposits', String(data.stats.verifiedDepositsCount ?? data.deposits?.length ?? 0)],
          ['Total Deposit Sales', formatGhs(data.stats.totalSalesGhs)],
          ['Sales Today', formatGhs(data.stats.salesTodayGhs ?? 0)],
          [`Your Share (${data.subAdmin.agentSharePercent}%)`, formatGhs(data.stats.agentCommissionGhs)],
          [`Platform Share (${data.subAdmin.platformSharePercent}%)`, formatGhs(data.stats.platformShareGhs)],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#121216]"
          >
            <div className="text-[11px] text-neutral-500">{label}</div>
            <div className="mt-1 font-mono text-base font-bold tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      {/* Live Assigned Customer Deposit Sales */}
      <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
          <div>
            <div className="text-sm font-semibold">Assigned Customer Deposit Sales</div>
            <p className="text-[11px] text-neutral-500">
              Every verified deposit made by users assigned to you appears here automatically (refreshes every 15s).
            </p>
          </div>
          <span className="rounded-lg bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            Total: {formatGhs(data.stats.totalSalesGhs)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
              <tr>
                <th className="px-4 py-2.5">Customer</th>
                <th className="px-3 py-2.5">Reference</th>
                <th className="px-3 py-2.5 text-right">Deposit Amount</th>
                <th className="px-3 py-2.5 text-right">
                  Your Share ({data.subAdmin.agentSharePercent}%)
                </th>
                <th className="px-4 py-2.5 text-right">Date &amp; Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {(data.deposits ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-neutral-500">
                    No verified customer deposits yet. When your assigned users deposit, their sales appear here immediately.
                  </td>
                </tr>
              ) : (
                (data.deposits ?? []).map((dep) => (
                  <tr key={dep.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold">{dep.userFullName || 'Assigned Customer'}</div>
                      <div className="text-[11px] text-neutral-500">
                        {dep.userEmail || dep.userAccountId || ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{dep.reference}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                      {formatGhs(dep.amountGhs)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatGhs(dep.agentShareGhs ?? 0)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[11px] text-neutral-500">
                      {new Date(dep.verifiedAt ?? dep.createdAt).toLocaleString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
          <div className="border-b border-neutral-200 px-4 py-3 text-sm font-semibold dark:border-neutral-800">
            Your Referred Users
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                <tr>
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {data.referredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-neutral-500">
                      Share your referral link to onboard players.
                    </td>
                  </tr>
                ) : (
                  data.referredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-2.5 font-mono">{u.accountId}</td>
                      <td className="px-3 py-2.5">
                        <div>{u.fullName}</div>
                        <div className="text-[11px] text-neutral-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-2.5 font-semibold">{u.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
          <div className="border-b border-neutral-200 px-4 py-3 text-sm font-semibold dark:border-neutral-800">
            Commission Ledger ({data.subAdmin.agentSharePercent} / {data.subAdmin.platformSharePercent} Split)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                <tr>
                  <th className="px-4 py-2.5">Deposit Ref</th>
                  <th className="px-3 py-2.5 text-right">Sale</th>
                  <th className="px-3 py-2.5 text-right">{data.subAdmin.agentSharePercent}% Agent</th>
                  <th className="px-4 py-2.5 text-right">{data.subAdmin.platformSharePercent}% Platform</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {data.commissions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-neutral-500">
                      No commissions accrued yet.
                    </td>
                  </tr>
                ) : (
                  data.commissions.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono">{c.betReference}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {formatGhs(c.eligibleAmountGhs)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatGhs(c.agentShareGhs)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatGhs(c.platformShareGhs)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
        </>
      )}
    </div>
  );
}
