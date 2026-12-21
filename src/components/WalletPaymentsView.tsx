import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  HelpCircle,
  Printer,
  Receipt,
  Smartphone,
  X,
} from 'lucide-react';
import { apiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import type {
  DepositRecord,
  LedgerTransaction,
  PaymentProvider,
  UserProfile,
  Wallet,
  WithdrawalRecord,
} from '../types';

interface WalletPaymentsViewProps {
  mode: 'DEPOSIT' | 'WITHDRAW';
  user: UserProfile | null;
  onRequireAuth: () => void;
  onWalletUpdated: (wallet: Wallet) => void;
  onBackToAccount?: () => void;
}

type DepositChannelTab = 'MOBILE_MONEY' | 'PAYBILL' | 'CARD';
type MomoNetworkKey = 'MTN' | 'TELECEL' | 'AIRTELTIGO';

const MOMO_NETWORKS: Array<{
  key: MomoNetworkKey;
  label: string;
  short: string;
  bg: string;
  text: string;
  ussdHint: string;
}> = [
  {
    key: 'MTN',
    label: 'MTN Mobile Money',
    short: 'MTN',
    bg: '#FFCB05',
    text: '#111114',
    ussdHint: "For MTN users, if a bill prompt isn't received, dial *170#, then select 6 and 3 to approve the transaction.",
  },
  {
    key: 'TELECEL',
    label: 'Telecel Cash',
    short: 'TEL',
    bg: '#E60000',
    text: '#FFFFFF',
    ussdHint: "For Telecel Cash users, if a prompt isn't received, dial *110# and check My Approvals to authorize the payment.",
  },
  {
    key: 'AIRTELTIGO',
    label: 'AirtelTigo Money',
    short: 'AT',
    bg: '#0057B8',
    text: '#FFFFFF',
    ussdHint: "For AirtelTigo Money users, if a prompt isn't received, dial *110# and select Approvals to confirm the deposit.",
  },
];

function maskGhanaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 'Add phone number';
  if (digits.startsWith('233') && digits.length >= 10) {
    const local = digits.slice(3);
    const prefix = local.slice(0, 2);
    const tail = local.slice(-3);
    return `+233 ${prefix}****${tail}`;
  }
  if (digits.length >= 8) {
    return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
  }
  return raw;
}

function NetworkBadge({ network }: { network: (typeof MOMO_NETWORKS)[number] }) {
  return (
    <div
      className="flex h-7 w-11 shrink-0 items-center justify-center rounded-[4px] border border-black/10 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
      style={{ backgroundColor: network.bg, color: network.text }}
    >
      <span className="font-sans text-[10px] font-black leading-none tracking-tight">
        {network.short}
      </span>
    </div>
  );
}

export function WalletPaymentsView({
  mode,
  user,
  onRequireAuth,
  onWalletUpdated,
  onBackToAccount,
}: WalletPaymentsViewProps) {
  const [tab, setTab] = useState<'DEPOSIT' | 'WITHDRAW' | 'LEDGER'>(mode);
  const [depositTab, setDepositTab] = useState<DepositChannelTab>('MOBILE_MONEY');
  const [providers, setProviders] = useState<PaymentProvider[]>([]);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);

  const [selectedProvider, setSelectedProvider] = useState<string>('MARKUP_PAY');
  const [selectedNetwork, setSelectedNetwork] = useState<MomoNetworkKey>('MTN');
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [accountDetails, setAccountDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState(user?.phone || '');
  const [networkModalOpen, setNetworkModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [receiptDeposit, setReceiptDeposit] = useState<DepositRecord | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const ADD_AMOUNTS = [2, 5, 10, 50, 100];

  function safeHttpsUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    setTab(mode);
  }, [mode]);

  useEffect(() => {
    if (user?.phone && !phone) {
      setPhone(user.phone);
      setPhoneDraft(user.phone);
    }
  }, [user?.phone]);

  useEffect(() => {
    if (tab === 'DEPOSIT') {
      setSelectedProvider('MARKUP_PAY');
    } else if (tab === 'WITHDRAW' && providers.length > 0) {
      const enabled = providers.find((p) => p.enabled);
      if (enabled && !providers.some((p) => p.code === selectedProvider && p.enabled)) {
        setSelectedProvider(enabled.code);
      }
    }
  }, [tab, providers]);

  async function loadAll() {
    const provRes = await apiFetch<{ providers: PaymentProvider[] }>('/api/payments/providers');
    setProviders(provRes.providers);
    if (tab === 'DEPOSIT') {
      setSelectedProvider('MARKUP_PAY');
    } else {
      const firstEnabled = provRes.providers.find((p) => p.enabled);
      if (firstEnabled && !provRes.providers.some((p) => p.code === selectedProvider && p.enabled)) {
        setSelectedProvider(firstEnabled.code);
      }
    }
    if (!user) return;
    const wRes = await apiFetch<{
      wallet: Wallet;
      transactions: LedgerTransaction[];
      deposits: DepositRecord[];
      withdrawals: WithdrawalRecord[];
    }>('/api/wallet');
    setWallet(wRes.wallet);
    setTransactions(wRes.transactions);
    setDeposits(wRes.deposits);
    setWithdrawals(wRes.withdrawals);
    onWalletUpdated(wRes.wallet);
  }

  useEffect(() => {
    void loadAll();
  }, [user]);

  async function copyReceiptText(d: DepositRecord) {
    const text = [
      'STRIKEBET Deposit Receipt',
      `Reference: ${d.reference}`,
      `Provider: ${d.providerCode} (${d.mode})`,
      `Amount: ${formatGhs(d.amountGhs)}`,
      `Phone: ${d.phone}`,
      `Status: ${d.status}`,
      `Date (GMT): ${new Date(d.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })}`,
      d.providerReference ? `Provider Ref: ${d.providerReference}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReceipt(true);
      window.setTimeout(() => setCopiedReceipt(false), 2000);
    } catch {
      setNotice(`Copy receipt reference manually: ${d.reference}`);
    }
  }

  async function handleDeposit(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const cleanPhone = phone.trim();
    if (!cleanPhone) {
      setPhoneDraft(phone);
      setPhoneModalOpen(true);
      setError('Please enter your mobile money phone number first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ deposit: DepositRecord }>('/api/payments/deposits/init', {
        method: 'POST',
        body: JSON.stringify({
          providerCode: 'MARKUP_PAY',
          amountGhs: Number(amount),
          phone: cleanPhone,
          network: selectedNetwork,
          idempotencyKey: createIdempotencyKey('dep'),
        }),
      });
      setNotice(res.deposit.statusMessage);
      setAmount('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initiate deposit.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyDeposit(depositIdOrRef: string) {
    setVerifyingId(depositIdOrRef);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ verified: boolean; message: string; wallet?: Wallet }>(
        `/api/payments/deposits/${depositIdOrRef}/verify`,
        { method: 'POST' }
      );
      if (res.wallet) onWalletUpdated(res.wallet);
      setNotice(res.message);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify payment status.');
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleWithdraw(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ withdrawal: WithdrawalRecord; wallet: Wallet }>(
        '/api/payments/withdrawals',
        {
          method: 'POST',
          body: JSON.stringify({
            providerCode: selectedProvider,
            amountGhs: Number(amount),
            accountDetails,
          }),
        }
      );
      setNotice(
        `Withdrawal ${res.withdrawal.reference} submitted for administrator review. Funds moved to pending escrow.`
      );
      setAccountDetails('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit withdrawal.');
    } finally {
      setSubmitting(false);
    }
  }

  const markupProvider = providers.find((p) => p.code === 'MARKUP_PAY');
  const activeProvider = providers.find((p) => p.code === selectedProvider);
  const minDeposit = markupProvider?.minDepositGhs ?? 5;
  const maxDeposit = markupProvider?.maxDepositGhs ?? 50000;
  const numericAmount = Number(amount);
  const depositAmountValid =
    amount.trim() !== '' &&
    Number.isFinite(numericAmount) &&
    numericAmount >= minDeposit &&
    numericAmount <= maxDeposit;
  const activeNetwork =
    MOMO_NETWORKS.find((n) => n.key === selectedNetwork) ?? MOMO_NETWORKS[0];

  function handleAddQuickAmount(delta: number) {
    const current = Number(amount);
    const next = (Number.isFinite(current) && current > 0 ? current : 0) + delta;
    setAmount(String(Math.min(maxDeposit, next)));
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      {/* Reference-Matched Mobile-First Deposit Surface */}
      {tab === 'DEPOSIT' && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white text-[#1B1E24] shadow-[0_6px_28px_rgba(0,0,0,0.08)]">
          {/* Red Top Bar: < Me | Deposit | ? */}
          <div className="flex h-13 items-center justify-between bg-[#E41827] px-3.5 text-white">
            <button
              type="button"
              onClick={() => {
                if (onBackToAccount) onBackToAccount();
                else setTab('LEDGER');
              }}
              className="flex min-w-[60px] items-center gap-0.5 text-[15px] font-medium hover:opacity-90"
            >
              <ChevronLeft className="h-5 w-5" />
              <span>Me</span>
            </button>
            <h1 className="text-[17px] font-bold tracking-tight">Deposit</h1>
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Deposit help"
              className="flex min-w-[60px] items-center justify-end hover:opacity-90"
            >
              <HelpCircle className="h-5 w-5" />
            </button>
          </div>

          {/* 3-Tab Strip: Mobile Money | Paybill | Card */}
          <div className="grid grid-cols-3 border-b border-[#E5E7EB] bg-white">
            {(
              [
                ['MOBILE_MONEY', 'Mobile Money'],
                ['PAYBILL', 'Paybill'],
                ['CARD', 'Card'],
              ] as Array<[DepositChannelTab, string]>
            ).map(([id, label]) => {
              const active = depositTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setDepositTab(id);
                    setError(null);
                  }}
                  className={`relative py-3.5 text-center text-[13.5px] font-semibold transition-colors ${
                    active ? 'text-[#111827]' : 'text-[#374151] hover:text-[#111827]'
                  }`}
                >
                  {label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#0D9737]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Main Deposit Body */}
          <div className="bg-white px-4 py-4 pb-6">
            {error && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {depositTab === 'MOBILE_MONEY' ? (
              <form onSubmit={handleDeposit} className="space-y-3.5">
                {/* Row 1: Phone Selector */}
                <div className="flex h-12 items-center justify-between rounded-[4px] border border-[#D1D5DB] bg-white px-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <Smartphone className="h-5 w-5 shrink-0 text-[#9CA3AF]" />
                    <span className="truncate text-[14.5px] font-medium tracking-wide text-[#1F2937]">
                      {phone ? maskGhanaPhone(phone) : user ? 'Add phone number' : 'Sign in to add number'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!user) {
                        onRequireAuth();
                        return;
                      }
                      setPhoneDraft(phone);
                      setPhoneModalOpen(true);
                    }}
                    className="ml-3 flex shrink-0 items-center gap-1 text-[13px] font-medium text-[#1F2937] hover:text-[#E41827]"
                  >
                    <span>Switch</span>
                    <ChevronRight className="h-4 w-4 text-[#9CA3AF]" />
                  </button>
                </div>

                {/* Row 2: Mobile Money Network Selector */}
                <div className="flex h-12 items-center justify-between rounded-[4px] border border-[#D1D5DB] bg-white px-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <NetworkBadge network={activeNetwork} />
                    <span className="truncate text-[14.5px] font-medium text-[#1F2937]">
                      {activeNetwork.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNetworkModalOpen(true)}
                    className="ml-3 flex shrink-0 items-center gap-1 text-[13px] font-medium text-[#1F2937] hover:text-[#E41827]"
                  >
                    <span>Switch</span>
                    <ChevronRight className="h-4 w-4 text-[#9CA3AF]" />
                  </button>
                </div>

                {/* Right-aligned Balance */}
                <div className="pt-1 text-right text-[12.5px] font-medium text-[#9CA3AF]">
                  Balance (GHS){' '}
                  {(wallet?.availableBalance ?? 0).toLocaleString('en-GH', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>

                {/* Amount (GHS) Input Box */}
                <div className="flex h-13 items-center justify-between rounded-[4px] border border-[#9CA3AF] bg-white px-3.5 focus-within:border-[#0D9737]">
                  <label
                    htmlFor="strikebet-deposit-amount"
                    className="shrink-0 pr-3 text-[14px] font-bold text-[#1F2937]"
                  >
                    Amount (GHS)
                  </label>
                  <input
                    id="strikebet-deposit-amount"
                    type="number"
                    inputMode="decimal"
                    min={minDeposit}
                    max={maxDeposit}
                    step="any"
                    placeholder={`min. ${minDeposit.toFixed(2)}`}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full min-w-0 bg-transparent text-right text-[15px] font-semibold text-[#111827] placeholder-[#9CA3AF] outline-none"
                  />
                </div>

                {/* 5 Additive Quick-Amount Buttons */}
                <div className="grid grid-cols-5 gap-2">
                  {ADD_AMOUNTS.map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => handleAddQuickAmount(delta)}
                      className="h-10 rounded-[4px] border border-[#D1D5DB] bg-white text-[13.5px] font-semibold text-[#1F2937] transition-colors hover:border-[#0D9737] hover:text-[#0D9737]"
                    >
                      +{delta}
                    </button>
                  ))}
                </div>

                {/* Full-Width Top Up Now Button */}
                <button
                  type="submit"
                  disabled={submitting || (user !== null && !depositAmountValid)}
                  className={`mt-1 h-12 w-full rounded-[4px] text-[15px] font-semibold transition-colors ${
                    user === null || (depositAmountValid && !submitting)
                      ? 'bg-[#0D9737] text-white hover:bg-[#0a7f2e]'
                      : 'cursor-not-allowed bg-[#E5E7EB] text-[#9CA3AF]'
                  }`}
                >
                  {submitting ? 'Processing...' : user ? 'Top Up Now' : 'Sign In to Top Up'}
                </button>

                {/* Numbered Instructions Block */}
                <div className="space-y-1 pt-2 text-[12px] leading-[1.45] text-[#8B929E]">
                  <p>
                    1. Maximum per transaction is GHS{' '}
                    {maxDeposit.toLocaleString('en-GH', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </p>
                  <p>2. Minimum per transaction is GHS {minDeposit.toFixed(2)}</p>
                  <p>3. STRIKEBET does not charge any fees on deposits.</p>
                  <p>
                    4. Your balance can only be withdrawn to the mobile number that you registered
                    with.
                  </p>
                  <p>
                    5. Add a backup number to avoid network issues: Deposit &gt; Mobile Money &gt;
                    Switch.
                  </p>
                  <p className="pt-0.5">
                    Note: Deposits are routed exclusively through Markup Pay. {activeNetwork.ussdHint}
                  </p>
                </div>
              </form>
            ) : depositTab === 'PAYBILL' ? (
              <div className="space-y-4 py-6 text-center">
                <p className="text-sm font-semibold text-[#1F2937]">
                  Paybill via Markup Pay
                </p>
                <p className="mx-auto max-w-sm text-xs leading-relaxed text-[#6B7280]">
                  STRIKEBET deposits are processed exclusively through Markup Pay Mobile Money. Use
                  the Mobile Money tab to initiate a verified top-up with instant receipt tracking.
                </p>
                <button
                  type="button"
                  onClick={() => setDepositTab('MOBILE_MONEY')}
                  className="h-10 rounded-[4px] bg-[#0D9737] px-6 text-xs font-semibold text-white hover:bg-[#0a7f2e]"
                >
                  Switch to Mobile Money
                </button>
              </div>
            ) : (
              <div className="space-y-4 py-6 text-center">
                <p className="text-sm font-semibold text-[#1F2937]">
                  Card Deposits Unavailable
                </p>
                <p className="mx-auto max-w-sm text-xs leading-relaxed text-[#6B7280]">
                  Direct bank card deposits are currently disabled. Please complete your GHS deposit
                  using Markup Pay under the Mobile Money tab.
                </p>
                <button
                  type="button"
                  onClick={() => setDepositTab('MOBILE_MONEY')}
                  className="h-10 rounded-[4px] bg-[#0D9737] px-6 text-xs font-semibold text-white hover:bg-[#0a7f2e]"
                >
                  Switch to Mobile Money
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Secondary Navigation Links for Withdraw & Ledger History */}
      <div className="flex items-center justify-center gap-2">
        {(
          [
            ['DEPOSIT', 'Deposit'],
            ['WITHDRAW', 'Withdraw'],
            ['LEDGER', 'Ledger History'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setError(null);
              setNotice(null);
            }}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === id
                ? 'bg-[#E41827] text-white'
                : 'border border-neutral-200 bg-white text-neutral-700 hover:border-red-500 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Recent Deposits & Receipt Access (below exact deposit screen) */}
      {user && tab === 'DEPOSIT' && deposits.length > 0 && (
        <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#121216]">
          <h3 className="mb-2.5 text-xs font-semibold text-neutral-900 dark:text-white">
            Recent Deposits
          </h3>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {deposits.slice(0, 8).map((d) => {
              const safeCheckout = safeHttpsUrl(d.checkoutUrl);
              return (
                <div key={d.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-neutral-900 dark:text-white">
                      {d.reference}
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatGhs(d.amountGhs)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                    <span>
                      {d.providerCode} · {d.mode}
                    </span>
                    <span
                      className={
                        d.status === 'VERIFIED'
                          ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                          : d.status === 'FAILED'
                            ? 'font-semibold text-red-600 dark:text-red-400'
                            : 'font-semibold text-amber-600 dark:text-amber-400'
                      }
                    >
                      {d.status}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReceiptDeposit(d)}
                      className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:border-red-500 dark:border-neutral-700 dark:text-neutral-200"
                    >
                      <Receipt className="h-3 w-3" />
                      Receipt
                    </button>
                    {d.status !== 'VERIFIED' && d.status !== 'FAILED' && (
                      <>
                        <button
                          type="button"
                          disabled={verifyingId === d.id}
                          onClick={() => void handleVerifyDeposit(d.id)}
                          className="rounded-md border border-neutral-300 px-2.5 py-1 text-[11px] font-semibold text-neutral-800 hover:border-red-500 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200"
                        >
                          {verifyingId === d.id ? 'Checking...' : 'Verify Payment Status'}
                        </button>
                        {safeCheckout && (
                          <a
                            href={safeCheckout}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md bg-[#E41827] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                          >
                            Complete Payment
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Withdraw Tab */}
      {tab === 'WITHDRAW' && (
        <div className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <form
            onSubmit={handleWithdraw}
            className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]"
          >
            <div>
              <h2 className="font-display text-2xl font-bold text-neutral-900 dark:text-white">
                Request Withdrawal
              </h2>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Available Balance:{' '}
                <strong className="font-mono text-neutral-900 dark:text-white">
                  {formatGhs(wallet?.availableBalance ?? 0)}
                </strong>
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                Payout Provider
              </label>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value)}
                className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              >
                {providers.map((p) => (
                  <option key={p.code} value={p.code} disabled={!p.enabled}>
                    {p.name} ({p.enabled ? p.mode : 'Disabled'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                Amount (GHS)
              </label>
              <input
                type="number"
                required
                min={activeProvider?.minWithdrawGhs ?? 10}
                max={activeProvider?.maxWithdrawGhs ?? 25000}
                step="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-sm font-semibold outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                Payout Account / MoMo Number
              </label>
              <input
                type="text"
                required
                value={accountDetails}
                onChange={(e) => setAccountDetails(e.target.value)}
                placeholder="e.g. 0241234567 (MTN MoMo)"
                className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !activeProvider?.enabled}
              className="h-11 w-full rounded-lg bg-[#E41827] text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {submitting ? 'Processing...' : user ? 'Submit Withdrawal Request' : 'Sign In to Withdraw'}
            </button>
          </form>

          {user && withdrawals.length > 0 && (
            <div className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#121216]">
              <h3 className="mb-2.5 text-xs font-semibold">Recent Withdrawals</h3>
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {withdrawals.slice(0, 6).map((w) => (
                  <div key={w.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold">{w.reference}</span>
                      <span className="font-mono font-bold tabular-nums">
                        {formatGhs(w.amountGhs)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] text-neutral-500">
                      <span>
                        {w.providerCode} · {w.accountDetails}
                      </span>
                      <span className="font-semibold">{w.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ledger History Tab */}
      {tab === 'LEDGER' && (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Description</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 text-right font-medium">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-neutral-500">
                      No ledger entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-3 font-mono text-[11px]">{tx.reference}</td>
                      <td className="px-3 py-3 font-semibold">{tx.type}</td>
                      <td className="px-3 py-3 text-neutral-700 dark:text-neutral-300">
                        {tx.description}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatGhs(tx.amountGhs)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                        {formatGhs(tx.balanceAfterGhs)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Switch Phone Number Modal */}
      {phoneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Switch Mobile Number</h3>
              <button
                type="button"
                onClick={() => setPhoneModalOpen(false)}
                aria-label="Close phone switcher"
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#6B7280]">
              Enter your registered or backup Ghana mobile money number for this deposit.
            </p>
            <input
              type="tel"
              value={phoneDraft}
              onChange={(e) => setPhoneDraft(e.target.value)}
              placeholder="+233 53 000 0000"
              className="mt-3 h-11 w-full rounded-lg border border-[#D1D5DB] px-3 text-sm font-medium outline-none focus:border-[#0D9737]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPhoneModalOpen(false)}
                className="h-9 rounded-lg border border-[#D1D5DB] px-4 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhone(phoneDraft.trim());
                  setPhoneModalOpen(false);
                }}
                className="h-9 rounded-lg bg-[#0D9737] px-4 text-xs font-semibold text-white hover:bg-[#0a7f2e]"
              >
                Use Number
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Switch Mobile Money Network Modal */}
      {networkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Select Mobile Money Network</h3>
              <button
                type="button"
                onClick={() => setNetworkModalOpen(false)}
                aria-label="Close network selector"
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[#6B7280]">
              All mobile money deposits are securely cleared through Markup Pay.
            </p>
            <div className="mt-3 space-y-2">
              {MOMO_NETWORKS.map((net) => (
                <button
                  key={net.key}
                  type="button"
                  onClick={() => {
                    setSelectedNetwork(net.key);
                    setNetworkModalOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-sm font-medium ${
                    selectedNetwork === net.key
                      ? 'border-[#0D9737] bg-emerald-50/60'
                      : 'border-[#E5E7EB] hover:border-[#9CA3AF]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <NetworkBadge network={net} />
                    <span>{net.label}</span>
                  </span>
                  {selectedNetwork === net.key && <Check className="h-4 w-4 text-[#0D9737]" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Help Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Deposit Help</h3>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close help"
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2 text-xs leading-relaxed text-[#4B5563]">
              <p>Deposits on STRIKEBET are cleared exclusively via Markup Pay.</p>
              <p>After clicking Top Up Now, approve the mobile money prompt on your handset or open the verified checkout link.</p>
              <p>{activeNetwork.ussdHint}</p>
            </div>
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="mt-4 h-9 w-full rounded-lg bg-[#E41827] text-xs font-semibold text-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {/* Transaction Receipt Modal */}
      {receiptDeposit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-[#E41827]" />
                <h3 className="font-display text-xl font-bold">Deposit Receipt</h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptDeposit(null)}
                aria-label="Close receipt"
                className="rounded-lg p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-2.5 text-xs">
              {[
                ['Reference', receiptDeposit.reference],
                ['Provider', `${receiptDeposit.providerCode} (${receiptDeposit.mode})`],
                ['Amount', formatGhs(receiptDeposit.amountGhs)],
                ['Phone', receiptDeposit.phone],
                ['Status', receiptDeposit.status],
                [
                  'Date (Ghana GMT)',
                  new Date(receiptDeposit.createdAt).toLocaleString('en-GB', {
                    timeZone: 'Africa/Accra',
                  }),
                ],
                ...(receiptDeposit.providerReference
                  ? [['Provider Reference', receiptDeposit.providerReference]]
                  : []),
                ...(receiptDeposit.verifiedAt
                  ? [
                      [
                        'Verified At (GMT)',
                        new Date(receiptDeposit.verifiedAt).toLocaleString('en-GB', {
                          timeZone: 'Africa/Accra',
                        }),
                      ],
                    ]
                  : []),
              ].map(([k, v]) => (
                <div key={String(k)} className="flex items-center justify-between gap-4">
                  <dt className="text-neutral-500 dark:text-neutral-400">{k}</dt>
                  <dd className="text-right font-mono font-semibold text-neutral-900 dark:text-white">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 rounded-lg bg-neutral-50 p-2.5 text-[11px] text-neutral-600 dark:bg-[#0A0A0C] dark:text-neutral-400">
              {receiptDeposit.statusMessage}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void copyReceiptText(receiptDeposit)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-xs font-semibold dark:border-neutral-700"
              >
                {copiedReceipt ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E41827] px-3.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
