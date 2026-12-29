import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Coins,
  PlusCircle,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet as WalletIcon,
} from 'lucide-react';
import { apiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import { formatGhanaDateTime } from '../lib/bookingReceipt';
import type { UserProfile, Wallet } from '../types';

export interface ManualCreditRow {
  id: string;
  reference: string;
  userId: string;
  targetName: string;
  targetEmail: string;
  targetAccountId: string;
  targetRole: string;
  amountGhs: number;
  balanceBeforeGhs: number;
  balanceAfterGhs: number;
  description: string;
  note: string;
  creditedByEmail: string;
  creditedByName: string;
  selfCredit: boolean;
  createdAt: string;
}

export interface CreditableAccount {
  id: string;
  accountId: string;
  fullName: string;
  email: string;
  phone?: string;
  role: 'USER' | 'SUB_ADMIN' | 'ADMIN';
  status: string;
  isOwner?: boolean;
  wallet?: {
    availableBalance: number;
    pendingBalance: number;
    totalDeposits?: number;
    totalWinnings?: number;
  };
}

interface ManualBalanceTabProps {
  currentUser: UserProfile;
  users: CreditableAccount[];
  credits: ManualCreditRow[];
  summary: { totalCreditsCount: number; totalCreditedGhs: number };
  ownerWallet: Wallet | null;
  onCreditSuccess: (result: {
    wallet: Wallet;
    targetUserId: string;
    message: string;
  }) => Promise<void> | void;
}

const QUICK_AMOUNTS = [50, 100, 500, 1000, 5000, 10000];

type RoleFilter = 'ALL' | 'SELF' | 'USER' | 'SUB_ADMIN';

export function ManualBalanceTab({
  currentUser,
  users,
  credits,
  summary,
  ownerWallet,
  onCreditSuccess,
}: ManualBalanceTabProps) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>(currentUser.id);
  const [amountInput, setAmountInput] = useState('100');
  const [noteInput, setNoteInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  // Ensure Main Admin himself is always selectable even if users list is still hydrating
  const accounts = useMemo<CreditableAccount[]>(() => {
    const list = Array.isArray(users) ? [...users] : [];
    const hasSelf = list.some((u) => u.id === currentUser.id);
    if (!hasSelf) {
      list.unshift({
        id: currentUser.id,
        accountId: currentUser.accountId,
        fullName: currentUser.fullName,
        email: currentUser.email,
        phone: currentUser.phone,
        role: currentUser.role,
        status: currentUser.status,
        isOwner: true,
        wallet: ownerWallet
          ? {
              availableBalance: ownerWallet.availableBalance,
              pendingBalance: ownerWallet.pendingBalance,
              totalDeposits: ownerWallet.totalDeposits,
              totalWinnings: ownerWallet.totalWinnings,
            }
          : { availableBalance: 0, pendingBalance: 0 },
      });
    }
    return list.sort((a, b) => {
      if (a.id === currentUser.id) return -1;
      if (b.id === currentUser.id) return 1;
      if (a.role === 'SUB_ADMIN' && b.role !== 'SUB_ADMIN') return -1;
      if (b.role === 'SUB_ADMIN' && a.role !== 'SUB_ADMIN') return 1;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [users, currentUser, ownerWallet]);

  const counts = useMemo(() => {
    let regularUsers = 0;
    let subAdmins = 0;
    for (const acc of accounts) {
      if (acc.role === 'SUB_ADMIN') subAdmins += 1;
      else if (acc.role === 'USER') regularUsers += 1;
    }
    return {
      all: accounts.length,
      regularUsers,
      subAdmins,
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter === 'SELF' && acc.id !== currentUser.id) return false;
      if (roleFilter === 'USER' && acc.role !== 'USER') return false;
      if (roleFilter === 'SUB_ADMIN' && acc.role !== 'SUB_ADMIN') return false;
      if (!q) return true;
      return (
        acc.fullName.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.accountId.toLowerCase().includes(q) ||
        (acc.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, search, currentUser.id]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedUserId) ?? accounts[0] ?? null,
    [accounts, selectedUserId]
  );

  const ownerAccount = useMemo(
    () => accounts.find((a) => a.id === currentUser.id) ?? null,
    [accounts, currentUser.id]
  );

  const ownerBalance =
    ownerWallet?.availableBalance ?? ownerAccount?.wallet?.availableBalance ?? 0;

  const parsedAmount = Math.round((Number(amountInput) || 0) * 100) / 100;
  const currentSelectedBalance = selectedAccount?.wallet?.availableBalance ?? 0;
  const projectedBalance =
    parsedAmount > 0
      ? Math.round((currentSelectedBalance + parsedAmount) * 100) / 100
      : currentSelectedBalance;

  async function handleSubmitCredit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    if (!selectedAccount) {
      setLocalError('Select an account to credit first.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0.5 || parsedAmount > 500_000) {
      setLocalError('Enter a valid amount between GHS 0.50 and GHS 500,000.00.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        duplicate: boolean;
        transaction?: { reference?: string };
        wallet: Wallet;
        targetUser: CreditableAccount;
      }>('/api/admin/wallet-credits', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: selectedAccount.id,
          amountGhs: parsedAmount,
          note: noteInput.trim(),
          idempotencyKey: createIdempotencyKey(`adm_bal_${selectedAccount.id}`),
        }),
      });

      const isSelf = selectedAccount.id === currentUser.id;
      const refText = res.transaction?.reference ? ` · Ref ${res.transaction.reference}` : '';
      const msg = isSelf
        ? `Added ${formatGhs(parsedAmount)} to your own Main Admin wallet. New balance: ${formatGhs(res.wallet.availableBalance)}${refText}.`
        : `Added ${formatGhs(parsedAmount)} to ${selectedAccount.fullName} (${selectedAccount.email}). New balance: ${formatGhs(res.wallet.availableBalance)}${refText}.`;

      setLocalSuccess(msg);
      setNoteInput('');
      await onCreditSuccess({
        wallet: res.wallet,
        targetUserId: selectedAccount.id,
        message: msg,
      });
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to add balance. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Hero Summary Banner */}
      <section className="rounded-2xl border border-neutral-200/70 bg-[#0F172A] p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Main Admin Wallet Control · Owner Only
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Manual Balance Top-Up
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-300">
              Credit GHS wallet balance directly to any player, sub-admin, or your own Main Admin
              account. Every credit is recorded atomically in PostgreSQL with a ledger reference and
              audit log entry.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Your Main Admin Wallet
              </div>
              <div className="mt-0.5 font-mono text-xl font-black tabular-nums text-amber-300">
                {formatGhs(ownerBalance)}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedUserId(currentUser.id);
                setRoleFilter('SELF');
                setSearch('');
                setLocalError(null);
              }}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#CA9A04] px-4 text-xs font-extrabold uppercase tracking-wide text-neutral-950 shadow-sm transition hover:bg-amber-400"
            >
              <WalletIcon className="h-4 w-4" />
              Credit Myself
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-3.5 sm:grid-cols-4">
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-400">Total Accounts</div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums">{counts.all}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-400">Sub-Admins</div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
              {counts.subAdmins}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-400">
              Manual Credits Issued
            </div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
              {summary.totalCreditsCount}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase text-slate-400">
              Total Credited (GHS)
            </div>
            <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-emerald-400">
              {formatGhs(summary.totalCreditedGhs)}
            </div>
          </div>
        </div>
      </section>

      {localError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          {localError}
        </div>
      )}
      {localSuccess && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{localSuccess}</span>
        </div>
      )}

      {/* 2-Column Picker + Credit Form */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Target Account Picker */}
        <section className="rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#CA9A04]" />
              <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                1. Select Account to Credit
              </h2>
            </div>
            <span className="text-[11px] text-neutral-500">
              {filteredAccounts.length} matching account{filteredAccounts.length === 1 ? '' : 's'}
            </span>
          </div>

          {/* Role filter pills */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', `All (${counts.all})`],
                ['SELF', 'Myself (Main Admin)'],
                ['USER', `Users (${counts.regularUsers})`],
                ['SUB_ADMIN', `Sub-Admins (${counts.subAdmins})`],
              ] as Array<[RoleFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setRoleFilter(key);
                  if (key === 'SELF') setSelectedUserId(currentUser.id);
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  roleFilter === key
                    ? 'bg-[#0F172A] text-white dark:bg-[#CA9A04] dark:text-neutral-950'
                    : 'border border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#181A20] dark:text-neutral-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search input */}
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, account ID (SB-...), or phone"
              className="h-10 w-full rounded-xl border border-neutral-300 bg-white pl-9 pr-3 text-xs outline-none focus:border-[#CA9A04] dark:border-neutral-700 dark:bg-[#0B0D10] dark:text-white"
            />
          </div>

          {/* Account list */}
          <div className="mt-3 max-h-[380px] space-y-1.5 overflow-y-auto pr-0.5">
            {filteredAccounts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-neutral-200 py-10 text-center text-xs text-neutral-500 dark:border-neutral-800">
                No accounts match your filter.
              </div>
            ) : (
              filteredAccounts.map((acc) => {
                const isSelected = selectedAccount?.id === acc.id;
                const isSelf = acc.id === currentUser.id;
                const balance = acc.wallet?.availableBalance ?? 0;

                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setSelectedUserId(acc.id);
                      setLocalError(null);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all ${
                      isSelected
                        ? 'border-[#CA9A04] bg-amber-50/70 ring-1 ring-[#CA9A04] dark:border-[#CA9A04] dark:bg-amber-950/25'
                        : 'border-neutral-200/80 bg-white hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#16181E] dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-neutral-900 dark:text-white">
                          {acc.fullName}
                        </span>
                        {isSelf ? (
                          <span className="rounded bg-[#CA9A04] px-1.5 py-0.5 text-[9px] font-black uppercase text-neutral-950">
                            YOU · MAIN ADMIN
                          </span>
                        ) : acc.role === 'SUB_ADMIN' ? (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                            SUB-ADMIN
                          </span>
                        ) : acc.role === 'ADMIN' ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-900">
                            ADMIN
                          </span>
                        ) : (
                          <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                            USER
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                        {acc.email} · <span className="font-mono">{acc.accountId}</span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-[10px] font-medium text-neutral-400">Balance</div>
                      <div className="font-mono text-xs font-extrabold tabular-nums text-neutral-900 dark:text-white">
                        {formatGhs(balance)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Amount & Submit Form */}
        <section className="rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216] lg:col-span-5">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-[#0D9737]" />
            <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
              2. Enter Credit Amount (GHS)
            </h2>
          </div>

          {selectedAccount ? (
            <form onSubmit={handleSubmitCredit} className="mt-3 space-y-4">
              {/* Selected Account Card */}
              <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-[#0B0D10]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                    <UserCheck className="h-3.5 w-3.5 text-[#0D9737]" />
                    Selected Recipient
                  </div>
                  <span className="rounded bg-[#0F172A] px-2 py-0.5 text-[10px] font-bold uppercase text-white dark:bg-[#CA9A04] dark:text-neutral-950">
                    {selectedAccount.id === currentUser.id
                      ? 'MAIN ADMIN (SELF)'
                      : selectedAccount.role === 'SUB_ADMIN'
                        ? 'SUB-ADMIN'
                        : 'USER'}
                  </span>
                </div>

                <div className="mt-1.5 text-sm font-extrabold text-neutral-900 dark:text-white">
                  {selectedAccount.fullName}
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {selectedAccount.email} · {selectedAccount.accountId}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-neutral-200 pt-2.5 text-xs dark:border-neutral-800">
                  <div>
                    <div className="text-[10px] text-neutral-500">Current Balance</div>
                    <div className="font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                      {formatGhs(currentSelectedBalance)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-neutral-500">After Credit</div>
                    <div className="font-mono font-extrabold tabular-nums text-[#0D9737]">
                      {formatGhs(projectedBalance)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Amount Presets */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Amount to Add (GHS)
                </label>
                <input
                  type="number"
                  min="0.50"
                  max="500000"
                  step="0.01"
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="h-11 w-full rounded-xl border border-neutral-300 bg-white px-3.5 font-mono text-base font-extrabold tabular-nums outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0B0D10] dark:text-white"
                  placeholder="0.00"
                />
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {QUICK_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAmountInput(String(amt))}
                      className={`h-8 rounded-lg border font-mono text-xs font-bold tabular-nums transition-colors ${
                        parsedAmount === amt
                          ? 'border-[#0D9737] bg-emerald-50 text-[#0D9737] dark:bg-emerald-950/40'
                          : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200'
                      }`}
                    >
                      +{amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Reason / Reference Note */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Note / Reason (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. Manual cash deposit, Sub-admin float, Owner balance top-up"
                  className="h-10 w-full rounded-xl border border-neutral-300 bg-white px-3 text-xs outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0B0D10] dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || parsedAmount < 0.5 || parsedAmount > 500_000}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0D9737] px-4 text-xs font-black uppercase tracking-wide text-white shadow-sm transition-colors hover:bg-[#0B822F] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PlusCircle className="h-4 w-4" />
                {submitting
                  ? 'Crediting Wallet...'
                  : `Add ${formatGhs(Math.max(0, parsedAmount))} to ${
                      selectedAccount.id === currentUser.id
                        ? 'My Account'
                        : selectedAccount.fullName
                    }`}
              </button>
            </form>
          ) : (
            <div className="mt-4 rounded-xl border border-dashed border-neutral-200 py-8 text-center text-xs text-neutral-500">
              Select an account on the left to add balance.
            </div>
          )}
        </section>
      </div>

      {/* Recent Manual Credits Ledger History */}
      <section className="rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
            Recent Manual Balance Credits
          </h2>
          <span className="text-[11px] text-neutral-500">
            Showing latest {credits.length} credit{credits.length === 1 ? '' : 's'}
          </span>
        </div>

        {credits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-200 py-8 text-center text-xs text-neutral-500 dark:border-neutral-800">
            No manual balance credits have been issued yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:border-neutral-800">
                  <th className="py-2 pr-3">Date (GMT)</th>
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Recipient</th>
                  <th className="py-2 pr-3 text-right">Added</th>
                  <th className="py-2 pr-3 text-right">Balance Change</th>
                  <th className="py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                {credits.map((c) => (
                  <tr key={c.id} className="align-top">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[11px] text-neutral-500">
                      {formatGhanaDateTime(c.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">
                      {c.reference}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-white">
                        <span>{c.targetName}</span>
                        <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          {c.selfCredit ? 'SELF' : c.targetRole}
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-500">{c.targetEmail}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-extrabold tabular-nums text-[#0D9737]">
                      +{formatGhs(c.amountGhs)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-[11px] tabular-nums text-neutral-600 dark:text-neutral-300">
                      {formatGhs(c.balanceBeforeGhs)} →{' '}
                      <strong className="text-neutral-900 dark:text-white">
                        {formatGhs(c.balanceAfterGhs)}
                      </strong>
                    </td>
                    <td className="py-2.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                      {c.note || c.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
