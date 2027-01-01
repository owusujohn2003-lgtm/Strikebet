import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Headphones,
  HelpCircle,
  Lock,
  Printer,
  Receipt,
  ShieldAlert,
  Smartphone,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import type {
  CustomerWithdrawalRestriction,
  DepositRecord,
  LedgerTransaction,
  MaintenanceStatus,
  PaymentApprovalStatus,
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
  onOpenSupport?: () => void;
}

type DepositChannelTab = 'MOBILE_MONEY' | 'PAYBILL' | 'CARD';
type WithdrawChannelTab = 'MOBILE_MONEY' | 'BANK';
type MomoNetworkKey = 'MTN' | 'TELECEL' | 'AIRTELTIGO';

const GHANA_BANKS = [
  'GTBank Ghana',
  'GCB Bank',
  'Ecobank Ghana',
  'Stanbic Bank Ghana',
  'Fidelity Bank Ghana',
  'Absa Bank Ghana',
  'Zenith Bank Ghana',
  'CalBank',
];

const MOMO_NETWORKS: Array<{
  key: MomoNetworkKey;
  label: string;
  withdrawLabel: string;
  providerCode: string;
  short: string;
  bg: string;
  text: string;
  ussdHint: string;
}> = [
  {
    key: 'TELECEL',
    label: 'Telecel Cash',
    withdrawLabel: 'Telecel',
    providerCode: 'TELECEL_CASH',
    short: 'TEL',
    bg: '#E60000',
    text: '#FFFFFF',
    ussdHint: "For Telecel Cash users, if a prompt isn't received, dial *110# and check My Approvals to authorize the payment.",
  },
  {
    key: 'MTN',
    label: 'MTN Mobile Money',
    withdrawLabel: 'MTN',
    providerCode: 'MTN_MOMO',
    short: 'MTN',
    bg: '#FFCB05',
    text: '#111114',
    ussdHint: "For MTN users, if a bill prompt isn't received, dial *170#, then select 6 and 3 to approve the transaction.",
  },
  {
    key: 'AIRTELTIGO',
    label: 'AirtelTigo Money',
    withdrawLabel: 'AT Money',
    providerCode: 'AIRTELTIGO_MONEY',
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
  if (digits.startsWith('0') && digits.length >= 9) {
    const local = digits.slice(1);
    return `+233 ${local.slice(0, 2)}****${local.slice(-3)}`;
  }
  if (digits.length >= 8) {
    return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
  }
  return raw;
}

function NetworkBadge({ network }: { network: (typeof MOMO_NETWORKS)[number] }) {
  if (network.key === 'TELECEL') {
    return (
      <div className="flex h-8 w-11 shrink-0 flex-col items-center justify-center rounded-[4px] border border-[#E5E7EB] bg-white px-1 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#E60000] font-sans text-[9px] font-black leading-none text-white">
          t
        </span>
        <span className="mt-0.5 font-sans text-[8px] font-extrabold leading-none tracking-tight text-[#E60000]">
          telecel
        </span>
      </div>
    );
  }
  return (
    <div
      className="flex h-8 w-11 shrink-0 items-center justify-center rounded-[4px] border border-black/10 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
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
  onOpenSupport,
}: WalletPaymentsViewProps) {
  const [tab, setTab] = useState<'DEPOSIT' | 'WITHDRAW' | 'LEDGER'>(mode);
  const [depositTab, setDepositTab] = useState<DepositChannelTab>('MOBILE_MONEY');
  const [withdrawTab, setWithdrawTab] = useState<WithdrawChannelTab>('MOBILE_MONEY');
  const [providers, setProviders] = useState<PaymentProvider[]>([]);
  const [paymentApproval, setPaymentApproval] = useState<PaymentApprovalStatus | null>(null);
  const [maintenance, setMaintenance] = useState<MaintenanceStatus | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [withdrawalRestriction, setWithdrawalRestriction] =
    useState<CustomerWithdrawalRestriction | null>(null);

  const [selectedProvider, setSelectedProvider] = useState<string>('MARKUP_PAY');
  const [selectedNetwork, setSelectedNetwork] = useState<MomoNetworkKey>(
    mode === 'WITHDRAW' ? 'TELECEL' : 'MTN'
  );
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState(user?.phone || '');
  const [bankName, setBankName] = useState(GHANA_BANKS[0]);
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountName, setBankAccountName] = useState(user?.fullName || '');
  const [submitting, setSubmitting] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState(user?.phone || '');
  const [networkModalOpen, setNetworkModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [withdrawableInfoOpen, setWithdrawableInfoOpen] = useState(false);
  const [receiptDeposit, setReceiptDeposit] = useState<DepositRecord | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [adminWithdrawalSuccess, setAdminWithdrawalSuccess] = useState<{
    withdrawal: WithdrawalRecord;
    wallet: Wallet;
    transaction?: LedgerTransaction | null;
  } | null>(null);
  const [copiedAdminWithdrawal, setCopiedAdminWithdrawal] = useState(false);

  const ADD_AMOUNTS = [200, 300, 500, 1000, 2000];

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
    setAmount('');
    setError(null);
    setNotice(null);
    if (mode === 'WITHDRAW') {
      setSelectedNetwork('TELECEL');
    }
  }, [mode]);

  useEffect(() => {
    if (user?.phone && !phone) {
      setPhone(user.phone);
      setPhoneDraft(user.phone);
    }
    if (user?.fullName && !bankAccountName) {
      setBankAccountName(user.fullName);
    }
  }, [user?.phone, user?.fullName]);

  useEffect(() => {
    if (tab === 'DEPOSIT') {
      setSelectedProvider('MARKUP_PAY');
    } else if (tab === 'WITHDRAW') {
      if (withdrawTab === 'BANK') {
        const bankProv =
          providers.find((p) => p.code === 'PAYSTACK' && p.enabled) ??
          providers.find((p) => p.code === 'MARKUP_PAY' && p.enabled) ??
          providers.find((p) => p.enabled);
        if (bankProv) setSelectedProvider(bankProv.code);
      } else {
        const netObj = MOMO_NETWORKS.find((n) => n.key === selectedNetwork);
        const match =
          (netObj && providers.find((p) => p.code === netObj.providerCode && p.enabled)) ||
          providers.find((p) => p.code === 'MARKUP_PAY' && p.enabled) ||
          providers.find((p) => p.enabled);
        if (match) setSelectedProvider(match.code);
      }
    }
  }, [tab, withdrawTab, selectedNetwork, providers]);

  async function loadAll() {
    const provRes = await apiFetch<{
      providers: PaymentProvider[];
      paymentApproval?: PaymentApprovalStatus;
      maintenance?: MaintenanceStatus;
    }>('/api/payments/providers');
    setProviders(provRes.providers);
    if (provRes.paymentApproval) {
      setPaymentApproval(provRes.paymentApproval);
    }
    if (provRes.maintenance) {
      setMaintenance(provRes.maintenance);
    }
    if (tab === 'DEPOSIT') {
      setSelectedProvider('MARKUP_PAY');
    } else {
      const firstEnabled = provRes.providers.find((p) => p.enabled);
      if (firstEnabled && !provRes.providers.some((p) => p.code === selectedProvider && p.enabled)) {
        setSelectedProvider(firstEnabled.code);
      }
    }
    if (!user) {
      setWithdrawalRestriction(null);
      return;
    }
    const [wRes, restrictionRes] = await Promise.all([
      apiFetch<{
        wallet: Wallet;
        transactions: LedgerTransaction[];
        deposits: DepositRecord[];
        withdrawals: WithdrawalRecord[];
        withdrawalRestriction?: CustomerWithdrawalRestriction | null;
      }>('/api/wallet'),
      apiFetch<{
        restricted: boolean;
        restriction: CustomerWithdrawalRestriction | null;
      }>('/api/payments/withdrawal-restriction').catch(() => null),
    ]);
    setWallet(wRes.wallet);
    if (wRes.wallet) {
      onWalletUpdated(wRes.wallet);
    }
    setTransactions(wRes.transactions);
    setDeposits(wRes.deposits);
    setWithdrawals(wRes.withdrawals);
    const activeRestriction =
      restrictionRes?.restricted && restrictionRes.restriction
        ? restrictionRes.restriction
        : wRes.withdrawalRestriction && wRes.withdrawalRestriction.status === 'RESTRICTED'
          ? wRes.withdrawalRestriction
          : null;
    setWithdrawalRestriction(activeRestriction);
    onWalletUpdated(wRes.wallet);
  }

  useEffect(() => {
    void loadAll();
  }, [user, tab]);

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
    if (depositsLocked) {
      setError(depositMaintenanceText);
      return;
    }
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

  const isAnyAdmin = user?.role === 'ADMIN' || user?.role === 'SUB_ADMIN';

  async function handleWithdraw(e: FormEvent) {
    e.preventDefault();
    if (user?.role !== 'ADMIN' && withdrawalRestriction && withdrawalRestriction.status === 'RESTRICTED') {
      setError(
        'Your withdrawal functionality is currently restricted. Please review the notice above or contact customer support.'
      );
      return;
    }
    if (!isAnyAdmin && withdrawalsLocked) {
      setError(withdrawalMaintenanceText);
      return;
    }
    if (!user) {
      onRequireAuth();
      return;
    }

    let resolvedAccount = '';
    if (withdrawTab === 'MOBILE_MONEY') {
      const cleanPhone = phone.trim();
      if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 7) {
        setPhoneDraft(phone);
        setPhoneModalOpen(true);
        setError('Please enter your registered Ghana mobile money number first.');
        return;
      }
      resolvedAccount = `${cleanPhone} (${activeNetwork.withdrawLabel})`;
    } else {
      const cleanAcc = bankAccountNumber.trim();
      const cleanName = bankAccountName.trim();
      if (cleanAcc.length < 6) {
        setError('Please enter a valid bank account number.');
        return;
      }
      resolvedAccount = `${bankName} · ${cleanAcc}${cleanName ? ` (${cleanName})` : ''}`;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        instantCompleted?: boolean;
        withdrawal: WithdrawalRecord;
        wallet: Wallet;
        transaction?: LedgerTransaction | null;
      }>(
        '/api/payments/withdrawals',
        {
          method: 'POST',
          body: JSON.stringify({
            providerCode: selectedProvider || 'MARKUP_PAY',
            amountGhs: Number(amount),
            accountDetails: resolvedAccount,
            idempotencyKey: createIdempotencyKey('wd'),
          }),
        }
      );
      if (res.wallet) {
        setWallet(res.wallet);
        onWalletUpdated(res.wallet);
      }
      if (isAnyAdmin && (res.instantCompleted || res.withdrawal.status === 'PAID')) {
        setAdminWithdrawalSuccess({
          withdrawal: res.withdrawal,
          wallet: res.wallet,
          transaction: res.transaction ?? null,
        });
        setCopiedAdminWithdrawal(false);
        setNotice(null);
      } else {
        setNotice(
          `Withdrawal ${res.withdrawal.reference} submitted for processing. Funds moved to pending escrow.`
        );
      }
      setAmount('');
      setBankAccountNumber('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit withdrawal.');
    } finally {
      setSubmitting(false);
    }
  }

  const markupProvider = providers.find((p) => p.code === 'MARKUP_PAY');
  const minDeposit = Math.max(200, markupProvider?.minDepositGhs ?? 200);
  const maxDeposit = markupProvider?.maxDepositGhs ?? 50000;
  const minWithdraw = 1;
  const maxWithdraw = 100000;
  const availableBalance = wallet?.availableBalance ?? 0;
  const numericAmount = Number(amount);
  const depositAmountValid =
    amount.trim() !== '' &&
    Number.isFinite(numericAmount) &&
    numericAmount >= minDeposit &&
    numericAmount <= maxDeposit;
  const withdrawAmountValid =
    amount.trim() !== '' &&
    Number.isFinite(numericAmount) &&
    numericAmount >= minWithdraw &&
    numericAmount <= maxWithdraw &&
    numericAmount <= availableBalance &&
    (withdrawTab === 'MOBILE_MONEY' || bankAccountNumber.trim().length >= 6);
  const activeNetwork =
    MOMO_NETWORKS.find((n) => n.key === selectedNetwork) ?? MOMO_NETWORKS[0];
  const depositsLocked = Boolean(maintenance?.depositsLocked);
  const withdrawalsLocked = Boolean(maintenance?.withdrawalsLocked);
  const depositMaintenanceText =
    maintenance?.depositsMaintenanceMessage?.trim() ||
    'Deposits are temporarily paused for scheduled maintenance. Please check back shortly.';
  const withdrawalMaintenanceText =
    maintenance?.withdrawalsMaintenanceMessage?.trim() ||
    'Withdrawals are temporarily paused for scheduled maintenance. Your balance is safe—please try again shortly.';

  function handleAddQuickAmount(delta: number) {
    const current = Number(amount);
    const next = (Number.isFinite(current) && current > 0 ? current : 0) + delta;
    setAmount(String(Math.min(maxDeposit, next)));
  }

  return (
    <div className="-mx-4 -mt-5 max-w-xl space-y-5 sm:mx-auto lg:mt-0">
      {/* Reference-Matched Mobile-First Deposit Surface */}
      {tab === 'DEPOSIT' && (
        <div className="overflow-hidden bg-white text-[#1B1E24] shadow-[0_6px_28px_rgba(0,0,0,0.08)] sm:rounded-xl sm:border sm:border-neutral-200">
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
            {paymentApproval &&
              !(
                paymentApproval.liveMtnMomoDepositsAllowed &&
                paymentApproval.sandboxTestingDisabled
              ) && (
                <div
                  className={`mb-3 rounded-lg border p-3 text-xs leading-relaxed ${
                    paymentApproval.sandboxTestingDisabled
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  <div className="font-semibold">
                    {paymentApproval.sandboxTestingDisabled
                      ? 'Sandbox Testing Disabled — Awaiting Final Live Payment Approvals'
                      : 'Sandbox Testing Mode Active — Live Real-Money Deposits Disabled'}
                  </div>
                  <p className="mt-1">
                    {paymentApproval.sandboxTestingDisabled
                      ? 'Sandbox testing has been disabled by the website owner. Live deposits will begin as soon as all remaining regulatory approvals and live Markup Pay credentials are confirmed.'
                      : 'Live MTN Mobile Money deposits remain disabled until the website owner disables sandbox testing mode and confirms Ghana Gaming Commission licensing and Markup Pay / MTN MoMo approvals.'}
                  </p>
                </div>
              )}

            {depositsLocked && (
              <div className="mb-3 rounded-xl border-2 border-red-300 bg-red-50 p-3.5 text-[#1B1E24]">
                <div className="flex items-center gap-2 text-xs font-extrabold text-red-800">
                  <Wrench className="h-4 w-4 shrink-0 text-red-600" />
                  <span>Deposits Temporarily Locked for Maintenance</span>
                </div>
                <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-red-950">
                  {depositMaintenanceText}
                </p>
              </div>
            )}

            {error && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="leading-relaxed">{error}</span>
                </div>
                {depositTab === 'MOBILE_MONEY' && user && depositAmountValid && !submitting && !depositsLocked && (
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      onClick={(ev) => void handleDeposit(ev as unknown as FormEvent)}
                      className="inline-flex h-8 items-center rounded bg-[#E41827] px-3 text-[11.5px] font-semibold text-white hover:bg-[#C81220]"
                    >
                      Try Again
                    </button>
                  </div>
                )}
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
                    disabled={depositsLocked}
                    placeholder={depositsLocked ? 'Maintenance in progress' : `min. ${minDeposit.toFixed(2)}`}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full min-w-0 bg-transparent text-right text-[15px] font-semibold text-[#111827] placeholder-[#9CA3AF] outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>

                {/* 5 Additive Quick-Amount Buttons */}
                <div className="grid grid-cols-5 gap-2">
                  {ADD_AMOUNTS.map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      disabled={depositsLocked}
                      onClick={() => handleAddQuickAmount(delta)}
                      className="h-10 rounded-[4px] border border-[#D1D5DB] bg-white text-[13.5px] font-semibold text-[#1F2937] transition-colors hover:border-[#0D9737] hover:text-[#0D9737] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      +{delta}
                    </button>
                  ))}
                </div>

                {/* Full-Width Top Up Now Button */}
                <button
                  type="submit"
                  disabled={depositsLocked || submitting || (user !== null && !depositAmountValid)}
                  className={`mt-1 flex h-12 w-full items-center justify-center gap-2 rounded-[4px] text-[15px] font-semibold transition-colors ${
                    !depositsLocked && (user === null || (depositAmountValid && !submitting))
                      ? 'bg-[#0D9737] text-white hover:bg-[#0a7f2e]'
                      : 'cursor-not-allowed bg-[#E5E7EB] text-[#9CA3AF]'
                  }`}
                >
                  {depositsLocked ? (
                    <>
                      <Lock className="h-4 w-4" />
                      <span>Deposits Locked for Maintenance</span>
                    </>
                  ) : submitting ? (
                    'Processing...'
                  ) : user ? (
                    'Top Up Now'
                  ) : (
                    'Sign In to Top Up'
                  )}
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
                      {d.providerReference ? ` · Ref: ${d.providerReference}` : ''}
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
                      {d.status === 'VERIFIED'
                        ? 'SUCCESSFUL (WEBHOOK VERIFIED)'
                        : d.status === 'FAILED'
                          ? 'FAILED'
                          : 'PENDING WEBHOOK'}
                    </span>
                  </div>
                  {d.statusMessage && (
                    <div
                      className={`mt-1.5 rounded-md px-2.5 py-1.5 text-[11px] leading-snug ${
                        d.status === 'VERIFIED'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                          : d.status === 'FAILED'
                            ? 'bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300'
                            : 'bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                      }`}
                    >
                      {d.statusMessage}
                    </div>
                  )}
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
                          {verifyingId === d.id ? 'Checking...' : 'Check Payment Status'}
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

      {/* Reference-Matched Mobile-First Withdraw Surface */}
      {tab === 'WITHDRAW' && (
        <div className="space-y-4">
          <div className="min-h-[calc(100vh-4rem)] overflow-hidden bg-[#F4F5F7] text-[#1B1E24] shadow-[0_6px_28px_rgba(0,0,0,0.08)] sm:min-h-0 sm:rounded-xl sm:border sm:border-neutral-200">
            {/* Red Top Bar: < Me | Withdraw | ? */}
            <div className="flex h-13 items-center justify-between bg-[#E41827] px-3.5 text-white">
              <button
                type="button"
                onClick={() => {
                  if (onBackToAccount) onBackToAccount();
                  else setTab('LEDGER');
                }}
                className="flex min-h-[44px] min-w-[60px] items-center gap-0.5 text-[16px] font-medium hover:opacity-90"
              >
                <ChevronLeft className="h-5 w-5" />
                <span>Me</span>
              </button>
              <h1 className="text-[18px] font-bold tracking-tight">Withdraw</h1>
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label="Withdraw help"
                className="flex min-h-[44px] min-w-[60px] items-center justify-end hover:opacity-90"
              >
                <HelpCircle className="h-6 w-6" />
              </button>
            </div>

            {/* 2-Tab Strip: Mobile Money | Bank */}
            <div className="grid grid-cols-2 border-b border-[#E5E7EB] bg-white">
              {(
                [
                  ['MOBILE_MONEY', 'Mobile Money'],
                  ['BANK', 'Bank'],
                ] as Array<[WithdrawChannelTab, string]>
              ).map(([id, label]) => {
                const active = withdrawTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setWithdrawTab(id);
                      setError(null);
                      setNotice(null);
                    }}
                    className={`relative py-3.5 text-center text-[15px] transition-colors ${
                      active
                        ? 'font-bold text-[#1F2937]'
                        : 'font-medium text-[#4B5563] hover:text-[#111827]'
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

            {/* Main Withdraw Body */}
            <form onSubmit={handleWithdraw} className="space-y-4 px-4 pb-10 pt-5">
              {withdrawalRestriction && withdrawalRestriction.status === 'RESTRICTED' && (
                <div
                  role="alert"
                  className="overflow-hidden rounded-xl border-2 border-[#E41827] bg-white shadow-md"
                >
                  <div className="flex items-center justify-between gap-2 bg-[#E41827] px-4 py-3 text-white">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-5 w-5 shrink-0" />
                      <span className="text-[13px] font-extrabold uppercase tracking-wider">
                        WITHDRAWAL ACCESS RESTRICTED
                      </span>
                    </div>
                    <span className="rounded bg-black/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      {withdrawalRestriction.restrictionType === 'TEMPORARY'
                        ? 'Temporarily Restricted'
                        : 'Under Review'}
                    </span>
                  </div>

                  <div className="space-y-3.5 p-4 text-[#111317]">
                    <p className="text-[14px] font-bold text-[#111317]">
                      Your withdrawal functionality is currently under review.
                    </p>

                    {/* Exact Custom Disclaimer Written by Admin */}
                    <div className="rounded-lg border border-red-200 bg-[#FFF5F5] p-3.5 text-[13px] leading-relaxed text-[#1F2937] whitespace-pre-line">
                      {withdrawalRestriction.disclaimerMessage}
                    </div>

                    <div className="grid grid-cols-1 gap-2 rounded-lg border border-neutral-200 bg-[#F8F9FA] p-3 text-[12px] sm:grid-cols-2">
                      <div>
                        <span className="font-semibold text-[#6B7280]">Status: </span>
                        <span className="font-extrabold text-[#E41827]">
                          {withdrawalRestriction.restrictionType === 'TEMPORARY'
                            ? 'Temporarily Restricted'
                            : 'Under Review'}
                        </span>
                      </div>
                      {withdrawalRestriction.restrictedAt && (
                        <div className="flex items-center gap-1 text-[#374151]">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                          <span className="font-semibold text-[#6B7280]">Applied:</span>
                          <span className="font-medium">
                            {new Date(withdrawalRestriction.restrictedAt).toLocaleString('en-GH', {
                              year: 'numeric',
                              month: 'short',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      )}
                      {withdrawalRestriction.reason && (
                        <div className="sm:col-span-2">
                          <span className="font-semibold text-[#6B7280]">Reason: </span>
                          <span className="font-semibold text-[#111317]">
                            {withdrawalRestriction.reason}
                          </span>
                        </div>
                      )}
                    </div>

                    <p className="text-[12.5px] leading-relaxed text-[#4B5563]">
                      <strong className="text-[#111317]">What to do next:</strong> Follow the
                      instructions above or contact customer support. Your wallet balance and
                      transaction history remain fully accessible.
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenSupport) onOpenSupport();
                          else if (onBackToAccount) onBackToAccount();
                        }}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#111317] px-4 text-xs font-bold text-white transition hover:bg-neutral-800"
                      >
                        <Headphones className="h-4 w-4" />
                        <span>Contact Customer Support</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('LEDGER')}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-bold text-[#111317] transition hover:bg-neutral-100"
                      >
                        <FileText className="h-4 w-4" />
                        <span>View Transaction History</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!isAnyAdmin && withdrawalsLocked && (
                <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3.5 text-[#1B1E24]">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-red-800">
                    <Wrench className="h-4 w-4 shrink-0 text-red-600" />
                    <span>Withdrawals Temporarily Locked for Maintenance</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-red-950">
                    {withdrawalMaintenanceText}
                  </p>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {withdrawTab === 'MOBILE_MONEY' ? (
                <>
                  {/* Row 1: Registered Phone Box */}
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
                    className="flex h-13 w-full items-center gap-3 rounded-[4px] border border-[#8E95A2] bg-[#F4F5F7] px-3.5 text-left transition-colors hover:border-[#4B5563]"
                  >
                    <Smartphone className="h-5 w-5 shrink-0 text-[#8E95A2]" strokeWidth={1.8} />
                    <span className="truncate font-sans text-[16px] font-medium tracking-wide text-[#1F2937] tabular-nums">
                      {phone ? maskGhanaPhone(phone) : user ? '+233 Add phone number' : '+233 Sign in to view'}
                    </span>
                  </button>

                  {/* Row 2: Network Selector Box (Telecel / MTN / AT + Switch >) */}
                  <div className="flex h-13 items-center justify-between rounded-[4px] border border-[#8E95A2] bg-[#F4F5F7] px-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <NetworkBadge network={activeNetwork} />
                      <span className="truncate text-[16px] font-medium text-[#1F2937]">
                        {activeNetwork.withdrawLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNetworkModalOpen(true)}
                      className="ml-3 flex min-h-[44px] shrink-0 items-center gap-1.5 text-[14.5px] font-medium text-[#1F2937] hover:text-[#E41827]"
                    >
                      <span>Switch</span>
                      <ChevronRight className="h-4 w-4 text-[#6B7280]" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Bank Selector */}
                  <div className="flex h-13 items-center justify-between rounded-[4px] border border-[#8E95A2] bg-white px-3.5">
                    <label htmlFor="withdraw-bank" className="shrink-0 pr-3 text-[14px] font-medium text-[#4B5563]">
                      Bank
                    </label>
                    <select
                      id="withdraw-bank"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="h-full w-full bg-transparent text-right text-[15px] font-semibold text-[#1F2937] outline-none"
                    >
                      {GHANA_BANKS.map((bank) => (
                        <option key={bank} value={bank}>
                          {bank}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Bank Account Number */}
                  <div className="flex h-13 items-center justify-between rounded-[4px] border border-[#8E95A2] bg-white px-3.5 focus-within:border-[#0D9737]">
                    <label htmlFor="withdraw-bank-acc" className="shrink-0 pr-3 text-[14px] font-medium text-[#4B5563]">
                      Account No.
                    </label>
                    <input
                      id="withdraw-bank-acc"
                      type="text"
                      inputMode="numeric"
                      value={bankAccountNumber}
                      onChange={(e) => setBankAccountNumber(e.target.value)}
                      placeholder="Enter account number"
                      className="w-full min-w-0 bg-transparent text-right font-mono text-[15px] font-semibold text-[#1F2937] placeholder-[#9CA3AF] outline-none tabular-nums"
                    />
                  </div>

                  {/* Account Holder Name */}
                  <div className="flex h-13 items-center justify-between rounded-[4px] border border-[#8E95A2] bg-white px-3.5 focus-within:border-[#0D9737]">
                    <label htmlFor="withdraw-bank-name" className="shrink-0 pr-3 text-[14px] font-medium text-[#4B5563]">
                      Account Name
                    </label>
                    <input
                      id="withdraw-bank-name"
                      type="text"
                      value={bankAccountName}
                      onChange={(e) => setBankAccountName(e.target.value)}
                      placeholder="Full name on account"
                      className="w-full min-w-0 bg-transparent text-right text-[15px] font-medium text-[#1F2937] placeholder-[#9CA3AF] outline-none"
                    />
                  </div>
                </>
              )}

              {/* Right-Aligned Balance & Withdrawable Balance */}
              <div className="space-y-1.5 pt-1 text-right">
                <div className="text-[13.5px] font-medium text-[#9CA3AF] tabular-nums">
                  Balance (GHS){' '}
                  {availableBalance.toLocaleString('en-GH', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="flex items-center justify-end gap-1.5 text-[14px] font-semibold text-[#1F2937] tabular-nums">
                  <button
                    type="button"
                    onClick={() => setWithdrawableInfoOpen((prev) => !prev)}
                    aria-label="What is Withdrawable Balance?"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#1F2937] hover:text-[#E41827]"
                  >
                    <HelpCircle className="h-4 w-4" />
                  </button>
                  <span>
                    Withdrawable Balance (GHS){' '}
                    {availableBalance.toLocaleString('en-GH', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
                {withdrawableInfoOpen && (
                  <p className="rounded-lg border border-[#D1D5DB] bg-white p-2.5 text-left text-[11.5px] leading-relaxed text-[#4B5563]">
                    Withdrawable Balance shows the settled GHS funds currently available for payout
                    to your registered mobile money number or bank account.
                  </p>
                )}
              </div>

              {/* Amount (GHS) Box */}
              <div className="flex h-13 items-center justify-between rounded-[4px] border border-[#8E95A2] bg-white px-3.5 focus-within:border-[#0D9737]">
                <label
                  htmlFor="strikebet-withdraw-amount"
                  className="shrink-0 pr-3 text-[15.5px] font-medium text-[#1F2937]"
                >
                  Amount (GHS)
                </label>
                <input
                  id="strikebet-withdraw-amount"
                  type="number"
                  inputMode="decimal"
                  min={minWithdraw}
                  max={maxWithdraw}
                  step="any"
                  disabled={
                    (!isAnyAdmin && withdrawalsLocked) ||
                    (user?.role !== 'ADMIN' &&
                      withdrawalRestriction !== null &&
                      withdrawalRestriction.status === 'RESTRICTED')
                  }
                  placeholder={
                    user?.role !== 'ADMIN' && withdrawalRestriction?.status === 'RESTRICTED'
                      ? 'Withdrawals restricted'
                      : !isAnyAdmin && withdrawalsLocked
                        ? 'Maintenance in progress'
                        : 'min. 1.00'
                  }
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full min-w-0 bg-transparent text-right text-[16px] font-medium text-[#111827] placeholder-[#9CA3AF] outline-none tabular-nums disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              {/* Full-Width Withdraw Button (Hidden/Disabled when Restricted) */}
              {user?.role !== 'ADMIN' && withdrawalRestriction?.status === 'RESTRICTED' ? (
                <div className="mt-2 flex h-13 w-full items-center justify-center gap-2 rounded-[4px] border border-red-200 bg-red-50 text-[15px] font-bold text-[#E41827]">
                  <Lock className="h-4 w-4" />
                  <span>Withdrawal Submissions Disabled — Under Review</span>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={
                    (!isAnyAdmin && withdrawalsLocked) ||
                    submitting ||
                    (user !== null && !withdrawAmountValid)
                  }
                  className={`mt-2 flex h-13 w-full items-center justify-center gap-2 rounded-[4px] text-[16px] font-semibold transition-colors ${
                    (isAnyAdmin || !withdrawalsLocked) && withdrawAmountValid && !submitting
                      ? 'bg-[#0D9737] text-white hover:bg-[#0A812E]'
                      : 'bg-[#DCDEE3] text-[#9CA3AF] disabled:cursor-not-allowed'
                  }`}
                >
                  {withdrawalsLocked ? (
                    <>
                      <Lock className="h-4 w-4" />
                      <span>Withdrawals Locked for Maintenance</span>
                    </>
                  ) : submitting ? (
                    'Processing...'
                  ) : (
                    'Withdraw'
                  )}
                </button>
              )}

              {/* Exact Numbered Rules Block */}
              <div className="space-y-1 pt-1 text-[13px] leading-[1.55] text-[#8B929E]">
                <p>1. Maximum per transaction is GHS 100,000.00.</p>
                <p>2. Minimum per transaction is GHS 1.00.</p>
                <p>3. Withdrawal is free, no transaction fees.</p>
              </div>
            </form>
          </div>

          {user && withdrawals.length > 0 && (
            <div className="mx-4 rounded-xl border border-neutral-200 bg-white p-4 sm:mx-0 dark:border-neutral-800 dark:bg-[#121216]">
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
        <div className="overflow-hidden bg-white shadow-[0_6px_28px_rgba(0,0,0,0.08)] sm:rounded-xl sm:border sm:border-neutral-200 dark:border-neutral-800 dark:bg-[#121216]">
          <div className="flex h-13 items-center justify-between bg-[#E41827] px-3.5 text-white">
            <button
              type="button"
              onClick={() => {
                if (onBackToAccount) onBackToAccount();
                else setTab('DEPOSIT');
              }}
              className="flex min-h-[44px] min-w-[60px] items-center gap-0.5 text-[16px] font-medium hover:opacity-90"
            >
              <ChevronLeft className="h-5 w-5" />
              <span>Me</span>
            </button>
            <h1 className="text-[18px] font-bold tracking-tight">Transaction Records</h1>
            <div className="min-w-[60px]" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Ref &amp; Time</th>
                  <th className="px-3 py-3 font-medium">Type &amp; Status</th>
                  <th className="px-3 py-3 font-medium">Description</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 text-right font-medium">Prev → New Balance</th>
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
                  transactions.map((tx) => {
                    const isDebit =
                      tx.direction === 'DEBIT' ||
                      tx.type === 'BET_STAKE' ||
                      tx.type === 'WITHDRAWAL_HOLD' ||
                      tx.type === 'WITHDRAWAL_PAID' ||
                      tx.balanceAfterGhs < tx.balanceBeforeGhs;
                    return (
                      <tr key={tx.id}>
                        <td className="px-4 py-3">
                          <div className="font-mono text-[11px] font-bold text-neutral-900 dark:text-white">
                            {tx.reference}
                          </div>
                          <div className="text-[10px] text-neutral-500">
                            {new Date(tx.createdAt).toLocaleString()}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-neutral-900 dark:text-white">{tx.type}</div>
                          <span className="inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {tx.status || 'COMPLETED'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-neutral-700 dark:text-neutral-300">
                          <div>{tx.description}</div>
                          {tx.relatedBetId && (
                            <div className="mt-0.5 font-mono text-[10px] text-neutral-400">
                              Ticket: {tx.relatedBetId}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${
                            isDebit ? 'text-[#E41827]' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isDebit ? '−' : '+'}
                          {formatGhs(tx.amountGhs)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[11px] tabular-nums text-neutral-600 dark:text-neutral-300">
                          {formatGhs(tx.balanceBeforeGhs)} →{' '}
                          <strong className="text-neutral-900 dark:text-white">
                            {formatGhs(tx.balanceAfterGhs)}
                          </strong>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Desktop Secondary Navigation Links for Deposit, Withdraw & Ledger History */}
      <div className="hidden items-center justify-center gap-2 sm:flex">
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
              Enter your registered or backup Ghana mobile money number for this{' '}
              {tab === 'WITHDRAW' ? 'withdrawal' : 'deposit'}.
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
              {tab === 'WITHDRAW'
                ? 'Choose your preferred Ghana mobile money network for payouts.'
                : 'All mobile money deposits are securely cleared through Markup Pay.'}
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
              <h3 className="text-base font-bold">
                {tab === 'WITHDRAW' ? 'Withdrawal Help' : 'Deposit Help'}
              </h3>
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
              {tab === 'WITHDRAW' ? (
                <>
                  <p>Minimum withdrawal is GHS 1.00 and maximum per transaction is GHS 100,000.00.</p>
                  <p>Withdrawals on STRIKEBET carry zero transaction fees.</p>
                  <p>
                    You can withdraw to Telecel, MTN Mobile Money, AT Money, or a Ghana bank account
                    using your verified balance.
                  </p>
                </>
              ) : (
                <>
                  <p>Minimum deposit on STRIKEBET is GHS {minDeposit.toFixed(2)}, cleared exclusively via Markup Pay.</p>
                  <p>After clicking Top Up Now, approve the mobile money prompt on your handset or open the verified checkout link.</p>
                  <p>{activeNetwork.ussdHint}</p>
                </>
              )}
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

      {/* Admin & Sub-Admin Instant Withdrawal Successful Confirmation Interface */}
      {adminWithdrawalSuccess && isAnyAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-withdrawal-success-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#111419]">
            {/* Top Emerald Success Banner */}
            <div className="relative bg-gradient-to-b from-[#0D9737] to-[#0A7A2C] px-5 pb-6 pt-7 text-center text-white">
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setAdminWithdrawalSuccess(null)}
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#0D9737] shadow-lg">
                <CheckCircle2 className="h-9 w-9" strokeWidth={2.4} />
              </div>
              <h3
                id="admin-withdrawal-success-title"
                className="text-xl font-black tracking-tight text-white"
              >
                Withdrawal Successful
              </h3>
              <p className="mt-1 text-xs font-medium text-emerald-100">
                Your payout has been processed and deducted from your balance immediately.
              </p>
              <div className="mt-4 inline-block rounded-xl bg-black/20 px-4 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-100">
                  Amount Withdrawn
                </div>
                <div className="mt-0.5 font-mono text-2xl font-black tracking-tight text-white tabular-nums">
                  {formatGhs(adminWithdrawalSuccess.withdrawal.amountGhs)}
                </div>
              </div>
            </div>

            {/* Receipt Details */}
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  Updated Available Balance
                </span>
                <span className="font-mono text-base font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums">
                  {formatGhs(adminWithdrawalSuccess.wallet.availableBalance)}
                </span>
              </div>

              <dl className="space-y-2.5 rounded-xl border border-neutral-200 bg-[#F8F9FA] p-3.5 text-xs dark:border-neutral-800 dark:bg-[#171B24]">
                {[
                  ['Status', 'PAID · COMPLETED'],
                  ['Reference', adminWithdrawalSuccess.withdrawal.reference],
                  ...(adminWithdrawalSuccess.transaction?.reference
                    ? [['Transaction ID', adminWithdrawalSuccess.transaction.reference]]
                    : []),
                  ['Destination', adminWithdrawalSuccess.withdrawal.accountDetails],
                  ['Channel', adminWithdrawalSuccess.withdrawal.providerCode.replace(/_/g, ' ')],
                  [
                    'Date & Time (GMT)',
                    new Date(adminWithdrawalSuccess.withdrawal.createdAt).toLocaleString('en-GB', {
                      timeZone: 'Africa/Accra',
                      year: 'numeric',
                      month: 'short',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    }),
                  ],
                ].map(([label, value]) => (
                  <div key={String(label)} className="flex items-center justify-between gap-3">
                    <dt className="text-neutral-500 dark:text-neutral-400">{label}</dt>
                    <dd
                      className={`text-right font-mono font-semibold ${
                        label === 'Status'
                          ? 'text-[#0D9737] dark:text-emerald-400'
                          : 'text-[#111419] dark:text-white'
                      }`}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const text = [
                      'STRIKEBET WITHDRAWAL RECEIPT',
                      `Status: PAID (Instant)`,
                      `Amount: ${formatGhs(adminWithdrawalSuccess.withdrawal.amountGhs)}`,
                      `Remaining Balance: ${formatGhs(adminWithdrawalSuccess.wallet.availableBalance)}`,
                      `Reference: ${adminWithdrawalSuccess.withdrawal.reference}`,
                      `Destination: ${adminWithdrawalSuccess.withdrawal.accountDetails}`,
                      `Date (GMT): ${new Date(adminWithdrawalSuccess.withdrawal.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })}`,
                    ].join('\n');
                    try {
                      await navigator.clipboard.writeText(text);
                      setCopiedAdminWithdrawal(true);
                      window.setTimeout(() => setCopiedAdminWithdrawal(false), 2000);
                    } catch {
                      // Ignore clipboard errors
                    }
                  }}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-[#111419] transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#171B24] dark:text-white dark:hover:bg-neutral-800"
                >
                  {copiedAdminWithdrawal ? (
                    <>
                      <Check className="h-4 w-4 text-[#0D9737]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copy Receipt</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminWithdrawalSuccess(null);
                    setTab('LEDGER');
                  }}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-[#111419] transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#171B24] dark:text-white dark:hover:bg-neutral-800"
                >
                  <FileText className="h-4 w-4" />
                  <span>Transactions</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setAdminWithdrawalSuccess(null)}
                className="flex h-11 w-full items-center justify-center rounded-lg bg-[#E41827] text-sm font-extrabold text-white transition hover:bg-[#C81220]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
