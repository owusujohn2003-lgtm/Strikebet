import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  Eraser,
  Gift,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { apiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import type {
  AdminWalletControlAction,
  UserProfile,
  Wallet,
  WalletControlAccount,
  WalletControlAdjustmentRow,
} from '../types';

interface WalletBalanceControlTabProps {
  currentUser: UserProfile;
  onBalanceAdjusted: (payload: {
    targetUserId: string;
    wallet: Wallet;
    message: string;
  }) => Promise<void> | void;
}

const ACTION_OPTIONS: Array<{
  key: AdminWalletControlAction;
  label: string;
  shortDesc: string;
  tone: 'red' | 'emerald' | 'amber' | 'slate';
}> = [
  {
    key: 'CLEAR',
    label: 'Clear Balance',
    shortDesc: 'Set available wallet to GH₵0.00 via immutable ledger entry',
    tone: 'red',
  },
  {
    key: 'ADD',
    label: 'Add Balance',
    shortDesc: 'Credit funds directly to the selected wallet',
    tone: 'emerald',
  },
  {
    key: 'DEDUCT',
    label: 'Deduct Balance',
    shortDesc: 'Debit funds without allowing negative balance',
    tone: 'amber',
  },
  {
    key: 'SET',
    label: 'Set Balance',
    shortDesc: 'Set exact non-negative target available balance',
    tone: 'slate',
  },
  {
    key: 'PROMOTIONAL_CREDIT',
    label: 'Promo Credit',
    shortDesc: 'Record promotional bonus credit separately in ledger',
    tone: 'emerald',
  },
  {
    key: 'REVERSAL',
    label: 'Reversal',
    shortDesc: 'Post an audited credit or debit financial reversal',
    tone: 'amber',
  },
];

function roleBadgeClass(role: string) {
  if (role === 'ADMIN') {
    return 'bg-[#E41827]/15 text-[#E41827] border-[#E41827]/30 dark:bg-[#E41827]/20 dark:text-red-300';
  }
  if (role === 'SUB_ADMIN') {
    return 'bg-[#CA9A04]/15 text-[#9A7400] border-[#CA9A04]/30 dark:bg-[#CA9A04]/20 dark:text-amber-300';
  }
  return 'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700';
}

export function WalletBalanceControlTab({
  currentUser,
  onBalanceAdjusted,
}: WalletBalanceControlTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'USER' | 'SUB_ADMIN' | 'ADMIN'>('ALL');
  const [accounts, setAccounts] = useState<WalletControlAccount[]>([]);
  const [adjustments, setAdjustments] = useState<WalletControlAdjustmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [action, setAction] = useState<AdminWalletControlAction>('CLEAR');
  const [amountInput, setAmountInput] = useState('');
  const [targetBalanceInput, setTargetBalanceInput] = useState('');
  const [reversalDirection, setReversalDirection] = useState<'DEBIT' | 'CREDIT'>('DEBIT');
  const [relatedBetId, setRelatedBetId] = useState('');
  const [reason, setReason] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function loadAccounts(q = searchQuery, role = roleFilter) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('email', q.trim());
      if (role !== 'ALL') params.set('role', role);
      const res = await apiFetch<{
        accounts: WalletControlAccount[];
        recentAdjustments: WalletControlAdjustmentRow[];
      }>(`/api/admin/wallet-control/accounts?${params.toString()}`);
      setAccounts(res.accounts ?? []);
      setAdjustments(res.recentAdjustments ?? []);
      if (res.accounts.length > 0 && !res.accounts.some((a) => a.id === selectedUserId)) {
        setSelectedUserId(res.accounts[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load wallet accounts.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAccounts(searchQuery, roleFilter);
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, roleFilter]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedUserId) ?? null,
    [accounts, selectedUserId]
  );

  const projectedCalculation = useMemo(() => {
    if (!selectedAccount) {
      return { valid: false, error: 'Select an account first.', projected: 0, delta: 0 };
    }
    const current = selectedAccount.availableBalanceGhs;
    if (action === 'CLEAR') {
      if (current <= 0) {
        return {
          valid: false,
          error: 'Account available balance is already GH₵0.00.',
          projected: 0,
          delta: 0,
        };
      }
      return { valid: true, error: null, projected: 0, delta: -current };
    }
    if (action === 'ADD' || action === 'PROMOTIONAL_CREDIT') {
      const amt = Number(amountInput);
      if (!Number.isFinite(amt) || amt <= 0) {
        return { valid: false, error: 'Enter a valid amount greater than GH₵0.00.', projected: current, delta: 0 };
      }
      const rounded = Math.round(amt * 100) / 100;
      return {
        valid: true,
        error: null,
        projected: Math.round((current + rounded) * 100) / 100,
        delta: rounded,
      };
    }
    if (action === 'DEDUCT') {
      const amt = Number(amountInput);
      if (!Number.isFinite(amt) || amt <= 0) {
        return { valid: false, error: 'Enter a valid deduction amount greater than GH₵0.00.', projected: current, delta: 0 };
      }
      const rounded = Math.round(amt * 100) / 100;
      if (rounded > current) {
        return {
          valid: false,
          error: `Deduction (${formatGhs(rounded)}) exceeds available balance (${formatGhs(current)}).`,
          projected: current,
          delta: -rounded,
        };
      }
      return {
        valid: true,
        error: null,
        projected: Math.round((current - rounded) * 100) / 100,
        delta: -rounded,
      };
    }
    if (action === 'SET') {
      if (targetBalanceInput.trim() === '') {
        return { valid: false, error: 'Enter the exact target balance (GH₵0.00 or higher).', projected: current, delta: 0 };
      }
      const next = Number(targetBalanceInput);
      if (!Number.isFinite(next) || next < 0) {
        return { valid: false, error: 'Target balance cannot be negative.', projected: current, delta: 0 };
      }
      const rounded = Math.round(next * 100) / 100;
      if (rounded === current) {
        return { valid: false, error: `Available balance is already ${formatGhs(current)}.`, projected: rounded, delta: 0 };
      }
      return {
        valid: true,
        error: null,
        projected: rounded,
        delta: Math.round((rounded - current) * 100) / 100,
      };
    }
    // REVERSAL
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      return { valid: false, error: 'Enter a valid reversal amount greater than GH₵0.00.', projected: current, delta: 0 };
    }
    const rounded = Math.round(amt * 100) / 100;
    if (reversalDirection === 'DEBIT' && rounded > current) {
      return {
        valid: false,
        error: `Debit reversal (${formatGhs(rounded)}) exceeds available balance (${formatGhs(current)}).`,
        projected: current,
        delta: -rounded,
      };
    }
    const delta = reversalDirection === 'CREDIT' ? rounded : -rounded;
    return {
      valid: true,
      error: null,
      projected: Math.round((current + delta) * 100) / 100,
      delta,
    };
  }, [selectedAccount, action, amountInput, targetBalanceInput, reversalDirection]);

  function openConfirmation() {
    setError(null);
    setSuccess(null);
    if (!selectedAccount) {
      setError('Select an account before applying a balance control action.');
      return;
    }
    if (!projectedCalculation.valid) {
      setError(projectedCalculation.error || 'Enter valid balance adjustment parameters.');
      return;
    }
    if (reason.trim().length < 5) {
      setError('Enter a mandatory audit reason (at least 5 characters) describing why this balance is being changed.');
      return;
    }
    setConfirmOpen(true);
  }

  async function executeAdjustment() {
    if (!selectedAccount) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        action,
        targetUserId: selectedAccount.id,
        targetEmail: selectedAccount.email,
        reason: reason.trim(),
        confirmed: true,
        idempotencyKey: createIdempotencyKey(`wctrl_${action.toLowerCase()}`),
      };
      if (action === 'ADD' || action === 'DEDUCT' || action === 'PROMOTIONAL_CREDIT' || action === 'REVERSAL') {
        payload.amountGhs = Number(amountInput);
      }
      if (action === 'SET') {
        payload.targetBalanceGhs = Number(targetBalanceInput);
      }
      if (action === 'REVERSAL') {
        payload.reversalDirection = reversalDirection;
        if (relatedBetId.trim()) payload.relatedBetId = relatedBetId.trim();
      }

      const res = await apiFetch<{
        reference: string | null;
        previousBalanceGhs: number;
        newBalanceGhs: number;
        deltaGhs: number;
        wallet: Wallet;
      }>('/api/admin/wallet-control/adjust', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const msg = `${action} completed for ${selectedAccount.email}: ${formatGhs(res.previousBalanceGhs)} → ${formatGhs(res.newBalanceGhs)} (Ref ${res.reference ?? 'ADJ'}).`;
      setSuccess(msg);
      setConfirmOpen(false);
      setAmountInput('');
      setTargetBalanceInput('');
      setRelatedBetId('');
      setReason('');
      await Promise.all([
        loadAccounts(searchQuery, roleFilter),
        onBalanceAdjusted({
          targetUserId: selectedAccount.id,
          wallet: res.wallet,
          message: msg,
        }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete wallet adjustment.');
      setConfirmOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Main Admin Security Header */}
      <div className="rounded-2xl border border-[#E41827]/25 bg-white p-4 shadow-sm dark:border-[#E41827]/35 dark:bg-[#121216]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E41827] text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight text-neutral-900 dark:text-white">
                  WALLET &amp; BALANCE CONTROL
                </h2>
                <span className="rounded bg-[#E41827]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E41827] dark:bg-[#E41827]/25 dark:text-red-300">
                  Main Admin Only
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Atomic PostgreSQL balance control for Users &amp; Sub-Admins. Every change is locked, confirmed, and permanently recorded in the immutable ledger.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadAccounts(searchQuery, roleFilter)}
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
      {success && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Search & Account Selector Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Account Lookup List */}
        <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm lg:col-span-5 dark:border-neutral-800 dark:bg-[#121216]">
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Search Account by Email, Name, or ID
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="e.g. player@email.com or SB-..."
                className="w-full rounded-xl border border-neutral-200 bg-neutral-50 py-2.5 pl-9 pr-3 text-sm text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181D] dark:text-white"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'USER', 'SUB_ADMIN', 'ADMIN'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    roleFilter === r
                      ? 'bg-[#111114] text-white dark:bg-[#E41827] dark:text-white'
                      : 'border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#18181D] dark:text-neutral-300'
                  }`}
                >
                  {r === 'ALL' ? 'All Accounts' : r === 'USER' ? 'Normal Users' : r === 'SUB_ADMIN' ? 'Sub-Admins' : 'Main Admin'}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
            {loading && accounts.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-500">Loading accounts...</div>
            ) : accounts.length === 0 ? (
              <div className="py-10 text-center text-xs text-neutral-500">
                No accounts match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              accounts.map((acc) => {
                const isSelected = acc.id === selectedUserId;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setSelectedUserId(acc.id);
                      setError(null);
                      setSuccess(null);
                    }}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-[#E41827] bg-[#E41827]/5 ring-1 ring-[#E41827]/30 dark:bg-[#E41827]/10'
                        : 'border-neutral-200/80 bg-neutral-50/70 hover:border-neutral-300 dark:border-neutral-800 dark:bg-[#17171C] dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-neutral-900 dark:text-white">
                            {acc.email}
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                          {acc.fullName} · {acc.accountId}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${roleBadgeClass(acc.role)}`}
                      >
                        {acc.role === 'SUB_ADMIN' ? 'Sub-Admin' : acc.role === 'ADMIN' ? 'Main Admin' : 'User'}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs">
                      <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Available Balance
                      </span>
                      <span className="font-mono font-extrabold tabular-nums text-neutral-900 dark:text-white">
                        {formatGhs(acc.availableBalanceGhs)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Selected Account Profile & Controlled Balance Form */}
        <div className="space-y-4 lg:col-span-7">
          {selectedAccount ? (
            <>
              {/* Account Financial Overview Card */}
              <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-900 text-xs font-black text-white dark:bg-[#E41827]">
                      <UserCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
                          {selectedAccount.email}
                        </h3>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${roleBadgeClass(selectedAccount.role)}`}
                        >
                          {selectedAccount.role}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {selectedAccount.fullName} · ID: {selectedAccount.accountId} · Status: {selectedAccount.status}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                      Available Wallet Balance
                    </p>
                    <p className="font-mono text-2xl font-black tabular-nums text-[#E41827]">
                      {formatGhs(selectedAccount.availableBalanceGhs)}
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-xl bg-neutral-50 p-2.5 dark:bg-[#18181E]">
                    <p className="text-[10px] font-semibold uppercase text-neutral-500">Current Total</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                      {formatGhs(selectedAccount.currentBalanceGhs)}
                    </p>
                    {selectedAccount.pendingBalanceGhs > 0 && (
                      <p className="text-[10px] text-amber-600 dark:text-amber-400">
                        Pending Escrow: {formatGhs(selectedAccount.pendingBalanceGhs)}
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl bg-neutral-50 p-2.5 dark:bg-[#18181E]">
                    <p className="text-[10px] font-semibold uppercase text-neutral-500">Total Deposits</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatGhs(selectedAccount.totalDepositsGhs)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-neutral-50 p-2.5 dark:bg-[#18181E]">
                    <p className="text-[10px] font-semibold uppercase text-neutral-500">Total Stakes</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                      {formatGhs(selectedAccount.totalStakesGhs)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-neutral-50 p-2.5 dark:bg-[#18181E]">
                    <p className="text-[10px] font-semibold uppercase text-neutral-500">Total Winnings</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatGhs(selectedAccount.totalWinningsGhs)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-neutral-50 p-2.5 dark:bg-[#18181E]">
                    <p className="text-[10px] font-semibold uppercase text-neutral-500">Total Withdrawals</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                      {formatGhs(selectedAccount.totalWithdrawalsGhs)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-neutral-50 p-2.5 dark:bg-[#18181E]">
                    <p className="text-[10px] font-semibold uppercase text-neutral-500">Available Now</p>
                    <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                      {formatGhs(selectedAccount.availableBalanceGhs)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Balance Action Panel */}
              <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <h4 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                  <WalletIcon className="h-4 w-4 text-[#E41827]" />
                  Select Controlled Balance Action
                </h4>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {ACTION_OPTIONS.map((opt) => {
                    const active = action === opt.key;
                    const Icon =
                      opt.key === 'CLEAR'
                        ? Eraser
                        : opt.key === 'ADD'
                          ? ArrowUpCircle
                          : opt.key === 'DEDUCT'
                            ? ArrowDownCircle
                            : opt.key === 'SET'
                              ? SlidersHorizontal
                              : opt.key === 'PROMOTIONAL_CREDIT'
                                ? Gift
                                : RotateCcw;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setAction(opt.key);
                          setError(null);
                        }}
                        className={`rounded-xl border p-2.5 text-left transition ${
                          active
                            ? 'border-[#E41827] bg-[#E41827] text-white shadow-sm'
                            : 'border-neutral-200 bg-neutral-50 text-neutral-800 hover:border-neutral-300 dark:border-neutral-700 dark:bg-[#18181E] dark:text-neutral-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{opt.label}</span>
                        </div>
                        <p
                          className={`mt-1 text-[10px] leading-snug ${
                            active ? 'text-white/85' : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          {opt.shortDesc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 space-y-3">
                  {action === 'CLEAR' && (
                    <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 text-xs text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
                      Clearing balance will reset <strong>{selectedAccount.email}</strong>&rsquo;s available wallet from{' '}
                      <strong className="font-mono">{formatGhs(selectedAccount.availableBalanceGhs)}</strong> to{' '}
                      <strong className="font-mono">GH₵0.00</strong> via a permanent{' '}
                      <code className="font-mono font-bold">ADMIN_ADJUSTMENT</code> ledger entry. Historical transactions are never deleted.
                    </div>
                  )}

                  {(action === 'ADD' ||
                    action === 'DEDUCT' ||
                    action === 'PROMOTIONAL_CREDIT' ||
                    action === 'REVERSAL') && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                          Amount (GH₵)
                        </label>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 font-mono text-sm font-bold text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181D] dark:text-white"
                        />
                      </div>

                      {action === 'REVERSAL' && (
                        <div>
                          <label className="mb-1 block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                            Reversal Direction
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            {(['DEBIT', 'CREDIT'] as const).map((dir) => (
                              <button
                                key={dir}
                                type="button"
                                onClick={() => setReversalDirection(dir)}
                                className={`rounded-xl border py-2.5 text-xs font-bold ${
                                  reversalDirection === dir
                                    ? 'border-[#E41827] bg-[#E41827] text-white'
                                    : 'border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-700 dark:bg-[#18181D] dark:text-neutral-300'
                                }`}
                              >
                                {dir === 'DEBIT' ? 'Debit (−)' : 'Credit (+)'}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {action === 'REVERSAL' && (
                    <div>
                      <label className="mb-1 block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                        Related Bet ID (Optional)
                      </label>
                      <input
                        type="text"
                        value={relatedBetId}
                        onChange={(e) => setRelatedBetId(e.target.value)}
                        placeholder="e.g. bet_..."
                        className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs font-mono text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181D] dark:text-white"
                      />
                    </div>
                  )}

                  {action === 'SET' && (
                    <div>
                      <label className="mb-1 block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                        Exact New Available Balance (GH₵)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={targetBalanceInput}
                        onChange={(e) => setTargetBalanceInput(e.target.value)}
                        placeholder="e.g. 500.00"
                        className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 font-mono text-sm font-bold text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181D] dark:text-white"
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                      Mandatory Audit Reason <span className="text-[#E41827]">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Explain the exact operational reason for this wallet adjustment (min 5 characters)..."
                      className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#18181D] dark:text-white"
                    />
                  </div>

                  {/* Live Projection Preview */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs dark:border-neutral-800 dark:bg-[#17171C]">
                    <div>
                      <span className="text-neutral-500">Projected Balance:</span>{' '}
                      <strong className="font-mono text-sm text-neutral-900 dark:text-white">
                        {formatGhs(projectedCalculation.projected)}
                      </strong>
                    </div>
                    <div className="font-mono font-bold">
                      <span
                        className={
                          projectedCalculation.delta > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : projectedCalculation.delta < 0
                              ? 'text-[#E41827]'
                              : 'text-neutral-500'
                        }
                      >
                        {projectedCalculation.delta >= 0 ? '+' : ''}
                        {formatGhs(projectedCalculation.delta)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={openConfirmation}
                    disabled={!projectedCalculation.valid || reason.trim().length < 5}
                    className="w-full rounded-xl bg-[#E41827] px-4 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#c81422] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Review &amp; Confirm {ACTION_OPTIONS.find((a) => a.key === action)?.label}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-[#121216]">
              Search and select an account on the left to inspect wallet totals and execute controlled balance adjustments.
            </div>
          )}
        </div>
      </div>

      {/* Permanent Immutable Admin Balance Adjustment Ledger */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="border-b border-neutral-100 px-4 py-3 dark:border-neutral-800">
          <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
            Immutable Admin Balance Adjustments &amp; Reversals Ledger
          </h3>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Permanent financial record — adjustments are never erased and always preserve previous &amp; new balances.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-[#16161B] dark:text-neutral-400">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Ref &amp; Time</th>
                <th className="px-3 py-2.5 font-semibold">Account</th>
                <th className="px-3 py-2.5 font-semibold">Action</th>
                <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                <th className="px-3 py-2.5 text-right font-semibold">Prev → New Balance</th>
                <th className="px-3 py-2.5 font-semibold">Admin</th>
                <th className="px-4 py-2.5 font-semibold">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {adjustments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-neutral-500">
                    No admin balance adjustments recorded yet.
                  </td>
                </tr>
              ) : (
                adjustments.map((row) => (
                  <tr key={row.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40">
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-[11px] font-bold text-neutral-900 dark:text-white">
                        {row.reference}
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        {new Date(row.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-neutral-900 dark:text-white">{row.userEmail}</div>
                      <div className="text-[10px] text-neutral-500">{row.targetRole}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          row.direction === 'DEBIT'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {row.action}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                        row.direction === 'DEBIT'
                          ? 'text-[#E41827]'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {row.direction === 'DEBIT' ? '−' : '+'}
                      {formatGhs(row.amountGhs)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-neutral-700 dark:text-neutral-300">
                      {formatGhs(row.balanceBeforeGhs)} → <strong>{formatGhs(row.balanceAfterGhs)}</strong>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                      {row.adminEmail || 'Main Admin'}
                    </td>
                    <td className="max-w-[220px] truncate px-4 py-2.5 text-[11px] text-neutral-600 dark:text-neutral-300" title={row.reason}>
                      {row.reason}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mandatory Confirmation Modal */}
      {confirmOpen && selectedAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-800 dark:bg-[#141418]">
            <div className="flex items-start justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#E41827]">
                  Mandatory Financial Confirmation
                </p>
                <h3 className="text-base font-extrabold text-neutral-900 dark:text-white">
                  Confirm {ACTION_OPTIONS.find((a) => a.key === action)?.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-xs dark:border-neutral-800 dark:bg-[#1A1A20]">
              <div className="flex justify-between gap-2">
                <span className="text-neutral-500">Account Email</span>
                <strong className="text-neutral-900 dark:text-white">{selectedAccount.email}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-500">Account Role</span>
                <strong className="text-neutral-900 dark:text-white">{selectedAccount.role}</strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-500">Current Balance</span>
                <strong className="font-mono text-neutral-900 dark:text-white">
                  {formatGhs(selectedAccount.availableBalanceGhs)}
                </strong>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-500">Requested Adjustment</span>
                <strong
                  className={`font-mono ${
                    projectedCalculation.delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#E41827]'
                  }`}
                >
                  {action} ({projectedCalculation.delta >= 0 ? '+' : ''}
                  {formatGhs(projectedCalculation.delta)})
                </strong>
              </div>
              <div className="flex justify-between gap-2 border-t border-neutral-200 pt-2 dark:border-neutral-700">
                <span className="font-bold text-neutral-700 dark:text-neutral-300">Projected New Balance</span>
                <strong className="font-mono text-sm text-neutral-900 dark:text-white">
                  {formatGhs(projectedCalculation.projected)}
                </strong>
              </div>
              <div className="border-t border-neutral-200 pt-2 dark:border-neutral-700">
                <span className="block text-neutral-500">Mandatory Audit Reason</span>
                <p className="mt-0.5 font-medium text-neutral-900 dark:text-white">{reason.trim()}</p>
              </div>
              <div className="flex justify-between gap-2 text-[11px] text-neutral-500">
                <span>Authorizing Main Admin</span>
                <span className="font-mono">{currentUser.email}</span>
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="flex-1 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-xs font-bold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void executeAdjustment()}
                className="flex-1 rounded-xl bg-[#E41827] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#c81422] disabled:opacity-50"
              >
                {submitting ? 'Applying Atomically...' : 'Confirm & Commit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
