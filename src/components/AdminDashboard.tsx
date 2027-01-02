import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Lock,
  Menu,
  RefreshCw,
  Share2,
  TrendingUp,
  Unlock,
  UserCheck,
  UserMinus,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import { STRIKEBET_LOGO_URL } from '../lib/brand';
import { ManualBalanceTab, type ManualCreditRow } from './ManualBalanceTab';
import { WalletBalanceControlTab } from './WalletBalanceControlTab';
import { FinancialReconciliationTab } from './FinancialReconciliationTab';
import { PublishGamesPanel } from './PublishGamesPanel';
import { ResetDashboardsTab } from './ResetDashboardsTab';
import { AdminPayoutLinkTab, RequestPayoutTab } from './SubAdminPayoutTab';
import { AdminBetsManager } from './AdminBetsManager';
import { WithdrawalRestrictionsTab } from './WithdrawalRestrictionsTab';
import type {
  BetRecord,
  DepositRecord,
  GameData365MonitorStatus,
  MaintenanceStatus,
  PaymentApprovalStatus,
  PaymentProvider,
  PublicSettings,
  UserProfile,
  Wallet,
  WithdrawalRecord,
} from '../types';

type AdminTab =
  | 'OVERVIEW'
  | 'WITHDRAWAL_RESTRICTIONS'
  | 'WALLET_CONTROL'
  | 'RECONCILIATION'
  | 'PUBLISH_GAMES'
  | 'MANUAL_CREDIT'
  | 'REAL_MONEY'
  | 'MAINTENANCE'
  | 'USERS'
  | 'DEPOSITS'
  | 'WITHDRAWALS'
  | 'BETS'
  | 'ODDS'
  | 'GATEWAYS'
  | 'APIS'
  | 'SYSTEM'
  | 'SUBADMINS'
  | 'WEBHOOKS'
  | 'PROMOS'
  | 'SUPPORT'
  | 'SETTINGS'
  | 'AUDIT'
  | 'RESET_DASHBOARDS'
  | 'CLEAR_SUBADMIN'
  | 'PAYOUT_LINK'
  | 'REQUEST_PAYOUT';

interface AdminDashboardProps {
  user: UserProfile;
  onExitToSportsbook?: () => void;
  onSettingsUpdated?: (nextSettings: PublicSettings) => void;
  onWalletUpdated?: (nextWallet: Wallet) => void;
}

const ALL_SUB_ADMIN_PERMISSIONS: Array<[string, string]> = [
  ['VIEW_USERS', 'View Users'],
  ['MANAGE_DEPOSITS', 'Verify Deposits'],
  ['MANAGE_WITHDRAWALS', 'Review Withdrawals'],
  ['MANAGE_BETS', 'Settle Bets'],
  ['MANAGE_SUPPORT', 'Support Replies'],
  ['VIEW_COMMISSIONS', 'View Commissions'],
];

function formatCedi(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `₵${num.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatAxisCedi(amount: number): string {
  if (amount >= 1000) return `₵${(amount / 1000).toFixed(amount % 1000 === 0 ? 0 : 1)}k`;
  return `₵${Math.round(amount)}`;
}

function getInitials(name: string, email: string): string {
  const clean = (name || '').trim();
  if (clean) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }
  return (email || 'SB').slice(0, 2).toUpperCase();
}

function StrikeCrest() {
  return (
    <img
      src={STRIKEBET_LOGO_URL}
      alt="STRIKEBET"
      className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-red-600/80 shadow-sm"
    />
  );
}

interface DailyPoint {
  date: string;
  label: string;
  amountGhs: number;
}

function NetworkSalesChart({ series }: { series: DailyPoint[] }) {
  const [range, setRange] = useState<7 | 14 | 30>(14);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const slice = useMemo(() => series.slice(-range), [series, range]);
  const maxVal = useMemo(() => {
    const peak = slice.reduce((m, p) => Math.max(m, p.amountGhs), 0);
    return peak > 0 ? peak * 1.15 : 1000;
  }, [slice]);

  const width = 560;
  const height = 210;
  const padLeft = 52;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const yTicks = [1, 0.75, 0.5, 0.25, 0].map((ratio) => ({
    ratio,
    value: maxVal * ratio,
    y: padTop + innerH * (1 - ratio),
  }));

  const coords = slice.map((pt, i) => {
    const x =
      slice.length <= 1 ? padLeft + innerW / 2 : padLeft + (i / (slice.length - 1)) * innerW;
    const y = padTop + innerH * (1 - Math.min(1, pt.amountGhs / maxVal));
    return { ...pt, x, y };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
      : '';

  const xLabelStep = Math.max(1, Math.ceil(slice.length / 5));
  const hovered = hoveredIdx !== null ? coords[hoveredIdx] : null;

  return (
    <div className="rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#CA9A04]" />
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">Network sales</h2>
        </div>
        <div className="flex items-center rounded-full bg-neutral-100 p-0.5 dark:bg-neutral-800">
          {([7, 14, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => {
                setRange(days);
                setHoveredIdx(null);
              }}
              className={`min-w-[34px] rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
                range === days
                  ? 'bg-[#CA9A04] text-white shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white'
              }`}
            >
              {days}
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-52 w-full select-none overflow-visible"
          role="img"
          aria-label="Network sales chart"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="strikebetSalesArea" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#CA9A04" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#CA9A04" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((t) => (
            <g key={t.ratio}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={t.y}
                y2={t.y}
                stroke="currentColor"
                strokeDasharray="4 4"
                className="text-neutral-200 dark:text-neutral-800"
              />
              <text
                x={padLeft - 8}
                y={t.y + 4}
                textAnchor="end"
                fontSize="11"
                className="fill-neutral-400 font-mono tabular-nums"
              >
                {formatAxisCedi(t.value)}
              </text>
            </g>
          ))}

          {areaPath && <path d={areaPath} fill="url(#strikebetSalesArea)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#CA9A04"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {coords.map((c, idx) => (
            <g key={c.date}>
              {(idx % xLabelStep === 0 || idx === coords.length - 1) && (
                <text
                  x={c.x}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10"
                  className="fill-neutral-400"
                >
                  {c.label}
                </text>
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={hoveredIdx === idx ? 5 : 3}
                fill="#CA9A04"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                className="cursor-pointer transition-all"
                onMouseEnter={() => setHoveredIdx(idx)}
              />
              <rect
                x={c.x - 14}
                y={padTop}
                width="28"
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoveredIdx(idx)}
              />
            </g>
          ))}
        </svg>

        {hovered && (
          <div className="pointer-events-none absolute top-2 right-2 rounded-lg border border-neutral-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md dark:border-neutral-700 dark:bg-[#0F172A]">
            <div className="text-neutral-500 dark:text-slate-300">{hovered.label}</div>
            <div className="font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatCedi(hovered.amountGhs)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminDashboard({
  user,
  onExitToSportsbook,
  onSettingsUpdated,
  onWalletUpdated,
}: AdminDashboardProps) {
  const isOwner = user.role === 'ADMIN';
  const perms = new Set(user.permissions ?? []);
  const can = (perm: string) => isOwner || perms.has(perm) || perms.has('ALL');

  const [tab, setTab] = useState<AdminTab>('OVERVIEW');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [autoOpenAssignedModal, setAutoOpenAssignedModal] = useState(false);
  const [deposits, setDeposits] = useState<DepositRecord[]>([]);
  const [depositSummary, setDepositSummary] = useState<{
    totalCount: number;
    verifiedCount: number;
    pendingCount: number;
    failedCount: number;
    totalVerifiedGhs: number;
    totalPendingGhs: number;
  } | null>(null);
  const [depositFilter, setDepositFilter] = useState<'ALL' | 'VERIFIED' | 'PENDING' | 'FAILED'>('ALL');
  const [adminTransactions, setAdminTransactions] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [bets, setBets] = useState<BetRecord[]>([]);
  const [oddsConfig, setOddsConfig] = useState<any>(null);
  const [gateways, setGateways] = useState<PaymentProvider[]>([]);
  const [markupProbe, setMarkupProbe] = useState<any>(null);
  const [probingMarkup, setProbingMarkup] = useState(false);
  const [apiStatus, setApiStatus] = useState<any>(null);
  const [systemStatus, setSystemStatus] = useState<any>(null);
  const [subAdminsData, setSubAdminsData] = useState<any>(null);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [manualCredits, setManualCredits] = useState<ManualCreditRow[]>([]);
  const [manualCreditSummary, setManualCreditSummary] = useState<{
    totalCreditsCount: number;
    totalCreditedGhs: number;
  }>({ totalCreditsCount: 0, totalCreditedGhs: 0 });
  const [ownerWallet, setOwnerWallet] = useState<Wallet | null>(null);

  // Promote existing user modal state
  const [promoteTarget, setPromoteTarget] = useState<any | null>(null);
  const [promotePerms, setPromotePerms] = useState<string[]>(
    ALL_SUB_ADMIN_PERMISSIONS.map(([k]) => k)
  );

  // Sub-admin create & promote-by-email form
  const [promoteEmailInput, setPromoteEmailInput] = useState('');
  const [promotingByEmail, setPromotingByEmail] = useState(false);
  const [saName, setSaName] = useState('');
  const [saEmail, setSaEmail] = useState('');
  const [saPassword, setSaPassword] = useState('');
  // Promo form
  const [promoTitle, setPromoTitle] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  // Broadcast form
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');
  // Support reply
  const [replyMap, setReplyMap] = useState<Record<string, string>>({});
  // Commission split draft
  const [splitInput, setSplitInput] = useState('30');
  // Payment provider & regulatory approval state
  const [paymentApproval, setPaymentApproval] = useState<PaymentApprovalStatus | null>(null);
  const [complianceDraft, setComplianceDraft] = useState({
    ghanaLicenseVerified: false,
    markupPayApproved: false,
    mtnMomoApproved: false,
    realMoneyBettingEnabled: false,
    sandboxTestingDisabled: false,
    requireKycForWithdrawals: true,
    ghanaLicenseNumber: '',
    paymentApprovalNote: '',
  });
  const [complianceDirty, setComplianceDirty] = useState(false);
  const [savingCompliance, setSavingCompliance] = useState(false);

  // Main admin Deposit & Withdrawal Maintenance Control Board state
  const [maintenanceStatus, setMaintenanceStatus] = useState<MaintenanceStatus | null>(null);
  const [maintenanceDraft, setMaintenanceDraft] = useState({
    depositsLocked: false,
    withdrawalsLocked: false,
    depositsMaintenanceMessage: '',
    withdrawalsMaintenanceMessage: '',
  });
  const [maintenanceDirty, setMaintenanceDirty] = useState(false);
  const [savingMaintenance, setSavingMaintenance] = useState(false);

  function syncDraftFromServer(
    settingsObj?: Record<string, any> | null,
    approvalObj?: PaymentApprovalStatus | null,
    force = false
  ) {
    if (!force && complianceDirty) return;
    setComplianceDraft((prev) => ({
      ghanaLicenseVerified:
        typeof approvalObj?.ghanaLicenseVerified === 'boolean'
          ? approvalObj.ghanaLicenseVerified
          : typeof settingsObj?.ghanaLicenseVerified === 'boolean'
            ? settingsObj.ghanaLicenseVerified
            : prev.ghanaLicenseVerified,
      markupPayApproved:
        typeof approvalObj?.markupPayApproved === 'boolean'
          ? approvalObj.markupPayApproved
          : typeof settingsObj?.markupPayApproved === 'boolean'
            ? settingsObj.markupPayApproved
            : prev.markupPayApproved,
      mtnMomoApproved:
        typeof approvalObj?.mtnMomoApproved === 'boolean'
          ? approvalObj.mtnMomoApproved
          : typeof settingsObj?.mtnMomoApproved === 'boolean'
            ? settingsObj.mtnMomoApproved
            : prev.mtnMomoApproved,
      realMoneyBettingEnabled:
        typeof approvalObj?.realMoneyBettingEnabled === 'boolean'
          ? approvalObj.realMoneyBettingEnabled
          : typeof settingsObj?.realMoneyBettingEnabled === 'boolean'
            ? settingsObj.realMoneyBettingEnabled
            : prev.realMoneyBettingEnabled,
      sandboxTestingDisabled:
        typeof approvalObj?.sandboxTestingDisabled === 'boolean'
          ? approvalObj.sandboxTestingDisabled
          : typeof settingsObj?.sandboxTestingDisabled === 'boolean'
            ? settingsObj.sandboxTestingDisabled
            : prev.sandboxTestingDisabled,
      requireKycForWithdrawals:
        typeof settingsObj?.requireKycForWithdrawals === 'boolean'
          ? settingsObj.requireKycForWithdrawals
          : prev.requireKycForWithdrawals,
      ghanaLicenseNumber:
        typeof approvalObj?.ghanaLicenseNumber === 'string'
          ? approvalObj.ghanaLicenseNumber
          : typeof settingsObj?.ghanaLicenseNumber === 'string'
            ? settingsObj.ghanaLicenseNumber
            : prev.ghanaLicenseNumber,
      paymentApprovalNote:
        typeof approvalObj?.paymentApprovalNote === 'string'
          ? approvalObj.paymentApprovalNote
          : typeof settingsObj?.paymentApprovalNote === 'string'
            ? settingsObj.paymentApprovalNote
            : prev.paymentApprovalNote,
    }));
  }

  function updateComplianceField<K extends keyof typeof complianceDraft>(
    key: K,
    value: (typeof complianceDraft)[K]
  ) {
    setComplianceDirty(true);
    setComplianceDraft((prev) => ({ ...prev, [key]: value }));
  }

  function toggleDisableSandboxMaster(disableSandbox: boolean) {
    setComplianceDirty(true);
    setComplianceDraft((prev) => ({
      ...prev,
      sandboxTestingDisabled: disableSandbox,
      realMoneyBettingEnabled: disableSandbox ? true : false,
    }));
  }

  async function saveComplianceGate() {
    setSavingCompliance(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{
        settings: Record<string, any>;
        paymentApproval: PaymentApprovalStatus;
        publicSettings?: PublicSettings;
      }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ghanaLicenseVerified: complianceDraft.ghanaLicenseVerified,
          markupPayApproved: complianceDraft.markupPayApproved,
          mtnMomoApproved: complianceDraft.mtnMomoApproved,
          realMoneyBettingEnabled: complianceDraft.realMoneyBettingEnabled,
          sandboxTestingDisabled: complianceDraft.sandboxTestingDisabled,
          requireKycForWithdrawals: complianceDraft.requireKycForWithdrawals,
          ghanaLicenseNumber: complianceDraft.ghanaLicenseNumber.trim(),
          paymentApprovalNote: complianceDraft.paymentApprovalNote.trim(),
        }),
      });
      if (res.paymentApproval) {
        setPaymentApproval(res.paymentApproval);
      }
      if (res.settings) {
        setOverview((prev: any) =>
          prev
            ? {
                ...prev,
                settings: res.settings,
                paymentApproval: res.paymentApproval ?? prev.paymentApproval,
              }
            : prev
        );
      }
      if (res.publicSettings) {
        onSettingsUpdated?.(res.publicSettings);
      }
      setComplianceDirty(false);
      syncDraftFromServer(res.settings, res.paymentApproval, true);
      setNotice(
        res.paymentApproval?.liveMtnMomoDepositsAllowed &&
          res.paymentApproval?.sandboxTestingDisabled
          ? 'Saved to PostgreSQL — Sandbox testing mode is DISABLED and STRIKEBET is now LIVE with real money.'
          : res.settings?.sandboxTestingDisabled
            ? 'Sandbox disable switch saved to PostgreSQL. Complete any remaining requirements listed below to unlock live real-money deposits.'
            : 'Saved to PostgreSQL — Site is currently in Sandbox Testing Mode.'
      );
      await refresh(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save Ghana Compliance Gate settings.'
      );
    } finally {
      setSavingCompliance(false);
    }
  }

  function syncMaintenanceFromServer(
    settingsObj?: Record<string, any> | null,
    maintObj?: MaintenanceStatus | null,
    force = false
  ) {
    const resolved: MaintenanceStatus = {
      depositsLocked:
        typeof maintObj?.depositsLocked === 'boolean'
          ? maintObj.depositsLocked
          : Boolean(settingsObj?.depositsLocked),
      withdrawalsLocked:
        typeof maintObj?.withdrawalsLocked === 'boolean'
          ? maintObj.withdrawalsLocked
          : Boolean(settingsObj?.withdrawalsLocked),
      depositsMaintenanceMessage:
        typeof maintObj?.depositsMaintenanceMessage === 'string'
          ? maintObj.depositsMaintenanceMessage
          : typeof settingsObj?.depositsMaintenanceMessage === 'string'
            ? settingsObj.depositsMaintenanceMessage
            : '',
      withdrawalsMaintenanceMessage:
        typeof maintObj?.withdrawalsMaintenanceMessage === 'string'
          ? maintObj.withdrawalsMaintenanceMessage
          : typeof settingsObj?.withdrawalsMaintenanceMessage === 'string'
            ? settingsObj.withdrawalsMaintenanceMessage
            : '',
      maintenanceUpdatedAt:
        maintObj?.maintenanceUpdatedAt ?? settingsObj?.maintenanceUpdatedAt ?? null,
      maintenanceUpdatedBy:
        maintObj?.maintenanceUpdatedBy ?? settingsObj?.maintenanceUpdatedBy ?? null,
    };
    setMaintenanceStatus(resolved);
    if (!force && maintenanceDirty) return;
    setMaintenanceDraft({
      depositsLocked: resolved.depositsLocked,
      withdrawalsLocked: resolved.withdrawalsLocked,
      depositsMaintenanceMessage: resolved.depositsMaintenanceMessage,
      withdrawalsMaintenanceMessage: resolved.withdrawalsMaintenanceMessage,
    });
  }

  function updateMaintenanceField<K extends keyof typeof maintenanceDraft>(
    key: K,
    value: (typeof maintenanceDraft)[K]
  ) {
    setMaintenanceDirty(true);
    setMaintenanceDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function saveMaintenanceControls(override?: Partial<typeof maintenanceDraft>) {
    setSavingMaintenance(true);
    setNotice(null);
    setError(null);
    const payload = {
      depositsLocked: override?.depositsLocked ?? maintenanceDraft.depositsLocked,
      withdrawalsLocked: override?.withdrawalsLocked ?? maintenanceDraft.withdrawalsLocked,
      depositsMaintenanceMessage: (
        override?.depositsMaintenanceMessage ?? maintenanceDraft.depositsMaintenanceMessage
      )
        .trim()
        .slice(0, 500),
      withdrawalsMaintenanceMessage: (
        override?.withdrawalsMaintenanceMessage ?? maintenanceDraft.withdrawalsMaintenanceMessage
      )
        .trim()
        .slice(0, 500),
    };
    try {
      const res = await apiFetch<{
        settings: Record<string, any>;
        maintenance?: MaintenanceStatus;
        publicSettings?: PublicSettings;
      }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.settings) {
        setOverview((prev: any) =>
          prev
            ? {
                ...prev,
                settings: res.settings,
                maintenance: res.maintenance ?? prev.maintenance,
              }
            : prev
        );
      }
      if (res.publicSettings) {
        onSettingsUpdated?.(res.publicSettings);
      }
      setMaintenanceDirty(false);
      syncMaintenanceFromServer(res.settings, res.maintenance ?? null, true);
      const lockedParts: string[] = [];
      if (payload.depositsLocked) lockedParts.push('Deposits');
      if (payload.withdrawalsLocked) lockedParts.push('Withdrawals');
      setNotice(
        lockedParts.length > 0
          ? `Maintenance lock saved to PostgreSQL — ${lockedParts.join(' & ')} locked with your user notice.`
          : 'Maintenance controls saved to PostgreSQL — both Deposits and Withdrawals are OPEN.'
      );
      await refresh(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save maintenance controls.'
      );
    } finally {
      setSavingMaintenance(false);
    }
  }

  async function refresh(forceSyncDraft = false) {
    setError(null);
    setLoading(true);
    try {
      const ov = await apiFetch<any>('/api/admin/overview');
      setOverview(ov);
      if (typeof ov?.metrics?.platformSharePercent === 'number') {
        setSplitInput(String(ov.metrics.platformSharePercent));
      }
      if (ov?.paymentApproval) {
        setPaymentApproval(ov.paymentApproval);
      }
      syncDraftFromServer(ov?.settings, ov?.paymentApproval, forceSyncDraft);
      syncMaintenanceFromServer(ov?.settings, ov?.maintenance ?? null, forceSyncDraft);

      const jobs: Array<Promise<void>> = [];
      if (can('VIEW_USERS')) {
        jobs.push(
          apiFetch<{ users: any[] }>('/api/admin/users').then((r) => setUsers(r.users))
        );
      }
      if (can('MANAGE_DEPOSITS')) {
        jobs.push(
          apiFetch<{
            deposits: DepositRecord[];
            summary?: {
              totalCount: number;
              verifiedCount: number;
              pendingCount: number;
              failedCount: number;
              totalVerifiedGhs: number;
              totalPendingGhs: number;
            };
          }>('/api/admin/deposits').then((r) => {
            setDeposits(r.deposits);
            if (r.summary) setDepositSummary(r.summary);
          }),
          apiFetch<{ transactions: any[] }>('/api/admin/transactions')
            .then((r) => setAdminTransactions(r.transactions))
            .catch(() => setAdminTransactions([]))
        );
      }
      if (can('MANAGE_WITHDRAWALS')) {
        jobs.push(
          apiFetch<{ withdrawals: WithdrawalRecord[] }>('/api/admin/withdrawals').then((r) =>
            setWithdrawals(r.withdrawals)
          )
        );
      }
      if (can('MANAGE_BETS')) {
        jobs.push(
          apiFetch<{ bets: BetRecord[] }>('/api/admin/bets').then((r) => setBets(r.bets))
        );
      }
      if (can('VIEW_COMMISSIONS')) {
        jobs.push(apiFetch('/api/admin/sub-admins').then((r) => setSubAdminsData(r)));
      }
      if (can('MANAGE_SUPPORT')) {
        jobs.push(
          apiFetch<{ tickets: any[] }>('/api/admin/support').then((r) => setTickets(r.tickets))
        );
      }
      if (isOwner) {
        jobs.push(
          apiFetch('/api/admin/odds-config').then((r) => setOddsConfig(r)),
          apiFetch<{ providers: PaymentProvider[] }>('/api/payments/providers').then((r) => {
            setGateways(r.providers);
          }),
          apiFetch<{ approval?: PaymentApprovalStatus } & Partial<PaymentApprovalStatus>>(
            '/api/admin/payment-approvals'
          )
            .then((r) => {
              const resolved = (r?.approval ?? r) as PaymentApprovalStatus;
              if (resolved && typeof resolved.ghanaLicenseVerified === 'boolean') {
                setPaymentApproval(resolved);
                syncDraftFromServer(ov?.settings, resolved, forceSyncDraft);
              }
            })
            .catch(() => undefined),
          apiFetch('/api/admin/api-monitor').then((r) => setApiStatus(r)),
          apiFetch('/api/admin/system-status').then((r) => setSystemStatus(r)),
          apiFetch<{ events: any[] }>('/api/admin/webhooks').then((r) => setWebhooks(r.events)),
          apiFetch<{ logs: any[] }>('/api/admin/audit-logs').then((r) => setAuditLogs(r.logs)),
          apiFetch<{
            credits: ManualCreditRow[];
            summary: { totalCreditsCount: number; totalCreditedGhs: number };
            ownerWallet: Wallet;
          }>('/api/admin/wallet-credits')
            .then((r) => {
              setManualCredits(r.credits ?? []);
              if (r.summary) setManualCreditSummary(r.summary);
              if (r.ownerWallet) setOwnerWallet(r.ownerWallet);
            })
            .catch(() => undefined)
        );
      }
      await Promise.all(jobs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh(true);
  }, []);

  // Automatically refresh sales overview & sub-admin deposit totals every 15s when visible
  useEffect(() => {
    if (tab !== 'OVERVIEW' && tab !== 'SUBADMINS' && tab !== 'DEPOSITS') return;
    let active = true;
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const ov = await apiFetch<any>('/api/admin/overview');
        if (!active) return;
        setOverview(ov);
        if (tab === 'SUBADMINS') {
          const sa = await apiFetch('/api/admin/sub-admins');
          if (active) setSubAdminsData(sa);
        } else if (tab === 'DEPOSITS') {
          const dep = await apiFetch<{ deposits: DepositRecord[]; summary?: any }>('/api/admin/deposits');
          if (active) {
            setDeposits(dep.deposits);
            if (dep.summary) setDepositSummary(dep.summary);
          }
        }
      } catch {
        // Silent background refresh retry on next tick
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [tab]);

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setNotice(null);
    setError(null);
    try {
      await fn();
      setNotice(successMessage);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function createSubAdmin(e: FormEvent) {
    e.preventDefault();
    const platformPct = overview?.metrics?.platformSharePercent ?? 30;
    const agentPct = overview?.metrics?.agentSharePercent ?? 70;
    await runAction(async () => {
      await apiFetch('/api/admin/sub-admins', {
        method: 'POST',
        body: JSON.stringify({ fullName: saName, email: saEmail, password: saPassword }),
      });
      setSaName('');
      setSaEmail('');
      setSaPassword('');
    }, `Sub-admin account created with ${agentPct}/${platformPct} commission split.`);
  }

  async function promoteUserByEmail(e: FormEvent) {
    e.preventDefault();
    const cleaned = promoteEmailInput.trim().toLowerCase();
    if (!cleaned) {
      setError('Please enter the user Gmail address.');
      return;
    }
    setNotice(null);
    setError(null);
    setPromotingByEmail(true);
    try {
      const res = await apiFetch<{ message?: string; user?: { email?: string }; subAdmin?: { referralCode?: string } }>(
        '/api/admin/sub-admins/promote-by-email',
        {
          method: 'POST',
          body: JSON.stringify({ email: cleaned }),
        }
      );
      setPromoteEmailInput('');
      setNotice(
        res.message ??
          `${res.user?.email ?? cleaned} is now a Sub-Admin${res.subAdmin?.referralCode ? ` (Code: ${res.subAdmin.referralCode})` : ''}.`
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not promote user to Sub-Admin.');
    } finally {
      setPromotingByEmail(false);
    }
  }

  async function confirmPromoteUser() {
    if (!promoteTarget) return;
    await runAction(async () => {
      await apiFetch(`/api/admin/users/${promoteTarget.id}/role`, {
        method: 'POST',
        body: JSON.stringify({
          role: 'SUB_ADMIN',
          permissions: promotePerms.length > 0 ? promotePerms : ['VIEW_USERS'],
        }),
      });
      setPromoteTarget(null);
    }, `${promoteTarget.email} is now a Sub-Admin with selected permissions.`);
  }

  async function createPromo(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      await apiFetch('/api/admin/promotions', {
        method: 'POST',
        body: JSON.stringify({ title: promoTitle, code: promoCode, description: promoDesc }),
      });
      setPromoTitle('');
      setPromoCode('');
      setPromoDesc('');
    }, 'Promotion published.');
  }

  async function sendBroadcast(e: FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      await apiFetch('/api/admin/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ title: bcTitle, message: bcMessage }),
      });
      setBcTitle('');
      setBcMessage('');
    }, 'Broadcast announcement sent.');
  }

  const tabs: Array<[AdminTab, string]> = useMemo(() => {
    const items: Array<[AdminTab, string]> = [
      ['OVERVIEW', 'Overview'],
      ['WITHDRAWAL_RESTRICTIONS', 'Withdrawal Restrictions'],
      ['PUBLISH_GAMES', 'Publish Games'],
    ];
    if (isOwner) items.push(['WALLET_CONTROL', 'Wallet & Balance Control']);
    if (isOwner) items.push(['RECONCILIATION', 'Reconciliation & Alerts']);
    if (isOwner) items.push(['MANUAL_CREDIT', 'Quick Add Balance']);
    if (!isOwner) items.push(['REQUEST_PAYOUT', 'Request Payout']);
    if (isOwner) items.push(['RESET_DASHBOARDS', 'Reset Dashboards']);
    if (isOwner) items.push(['CLEAR_SUBADMIN', 'Clear Sub-Admin']);
    if (isOwner) items.push(['PAYOUT_LINK', 'Payout Link']);
    if (isOwner) items.push(['REAL_MONEY', 'Live Money']);
    if (isOwner) items.push(['MAINTENANCE', 'Maintenance']);
    if (can('VIEW_USERS')) items.push(['USERS', 'Users']);
    if (can('MANAGE_DEPOSITS')) items.push(['DEPOSITS', 'Deposits']);
    if (can('MANAGE_WITHDRAWALS')) items.push(['WITHDRAWALS', 'Withdrawals']);
    if (can('MANAGE_BETS')) items.push(['BETS', 'Bets']);
    if (can('VIEW_COMMISSIONS')) items.push(['SUBADMINS', 'Sub-Admins']);
    if (isOwner) {
      items.push(
        ['ODDS', 'Odds Engine'],
        ['GATEWAYS', 'Gateways'],
        ['APIS', 'API Monitor'],
        ['SYSTEM', 'Casino & System'],
        ['WEBHOOKS', 'Webhooks'],
        ['PROMOS', 'Promos & Alerts']
      );
    }
    if (can('MANAGE_SUPPORT')) items.push(['SUPPORT', 'Support']);
    if (isOwner) {
      items.push(['SETTINGS', 'Settings'], ['AUDIT', 'Audit Logs']);
    }
    return items;
  }, [isOwner, user.permissions]);

  const refCode = overview?.operator?.referralCode || (isOwner ? 'STRIKE01' : user.accountId);
  const referralUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/register?ref=${refCode}`
      : `https://strikebet.app/register?ref=${refCode}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `Join STRIKEBET using my official link and start playing in GHS: ${referralUrl}`
  )}`;

  async function copyReferralLink() {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice(`Copy your link manually: ${referralUrl}`);
    }
  }

  const metrics = overview?.metrics ?? {
    platformSharePercent: 30,
    agentSharePercent: 70,
    totalNetworkSalesGhs: 0,
    businessShareGhs: 0,
    commissionOwedGhs: 0,
    paidOutGhs: 0,
    outstandingGhs: 0,
    customersCount: 0,
    salesTodayGhs: 0,
    sales7DaysGhs: 0,
    sales30DaysGhs: 0,
  };

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-neutral-900 dark:bg-[#0A0A0C] dark:text-[#F4F4F6]">
      {/* Reference-Matched Top Admin Header */}
      <header className="sticky top-0 z-30 border-b border-neutral-200/70 bg-white/95 backdrop-blur-md dark:border-neutral-800 dark:bg-[#0E0E12]/95">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open admin menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-700 shadow-sm transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#16161B] dark:text-neutral-200"
            >
              <Menu className="h-5 w-5" />
            </button>
            <StrikeCrest />
            <div className="min-w-0 leading-tight">
              <div className="flex items-baseline gap-0 font-display text-xl font-extrabold tracking-wide">
                <span className="text-neutral-900 dark:text-white">STRIKE</span>
                <span className="text-[#CA9A04]">BET</span>
              </div>
              <p className="truncate text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                {isOwner ? 'Main admin dashboard' : 'Sub-admin dashboard'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTab('WITHDRAWAL_RESTRICTIONS');
                setNotice(null);
                setAutoOpenAssignedModal(true);
              }}
              title="Restrict withdrawals for your assigned users only and publish a notice on their withdrawal page"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#E41827] px-3 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-[#C61320]"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Restrict Assigned Withdrawals</span>
              <span className="sm:hidden">Restrict</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              title="Refresh dashboard"
              aria-label="Refresh dashboard"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-600 transition hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#16161B] dark:text-neutral-300"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <div
              title={`${user.fullName} (${user.email})`}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#C89B1E] text-sm font-bold text-white shadow-sm"
            >
              {getInitials(user.fullName, user.email)}
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 pb-16">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
            {notice}
          </div>
        )}

        {/* Quick Section Tabs */}
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setNotice(null);
              }}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === id
                  ? 'bg-[#0F172A] text-white dark:bg-[#CA9A04] dark:text-neutral-950'
                  : 'border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* WITHDRAWAL RESTRICTIONS — Available to Main Admin AND All Authorized Sub-Admins */}
        {tab === 'WITHDRAWAL_RESTRICTIONS' && (
          <WithdrawalRestrictionsTab
            currentUserRole={user.role}
            currentUserEmail={user.email}
            autoOpenAssignedGroupModal={autoOpenAssignedModal}
            onAssignedGroupModalOpened={() => setAutoOpenAssignedModal(false)}
          />
        )}

        {/* PUBLISH GAMES — Available to Main Admin AND All Sub-Admins */}
        {tab === 'PUBLISH_GAMES' && <PublishGamesPanel />}

        {/* WALLET & BALANCE CONTROL — Main Admin ONLY Full Balance Management */}
        {isOwner && tab === 'WALLET_CONTROL' && (
          <WalletBalanceControlTab
            currentUser={user}
            onBalanceAdjusted={async ({ targetUserId, wallet: nextWallet, message }) => {
              if (targetUserId === user.id) {
                setOwnerWallet(nextWallet);
                onWalletUpdated?.(nextWallet);
              }
              setNotice(message);
              await refresh();
            }}
          />
        )}

        {/* FINANCIAL RECONCILIATION & SECURITY ALERTS — Main Admin ONLY */}
        {isOwner && tab === 'RECONCILIATION' && <FinancialReconciliationTab />}

        {/* ADD BALANCE — Owner-Only Manual Wallet Top-Up for Users, Sub-Admins & Main Admin Himself */}
        {isOwner && tab === 'MANUAL_CREDIT' && (
          <ManualBalanceTab
            currentUser={user}
            users={users}
            credits={manualCredits}
            summary={manualCreditSummary}
            ownerWallet={ownerWallet}
            onCreditSuccess={async ({ wallet: nextWallet, targetUserId, message }) => {
              if (targetUserId === user.id) {
                setOwnerWallet(nextWallet);
                onWalletUpdated?.(nextWallet);
              }
              setNotice(message);
              await refresh();
            }}
          />
        )}

        {/* RESET DASHBOARDS — Owner-Only Clear & Refresh for Main Admin + Sub-Admin Dashboards */}
        {isOwner && tab === 'RESET_DASHBOARDS' && (
          <ResetDashboardsTab
            mode="ALL"
            metrics={{
              totalNetworkSalesGhs: metrics.totalNetworkSalesGhs,
              businessShareGhs: metrics.businessShareGhs,
              commissionOwedGhs: metrics.commissionOwedGhs,
              outstandingGhs: metrics.outstandingGhs,
              customersCount: metrics.customersCount,
            }}
            counts={{
              bets: bets.length,
              deposits: deposits.length,
              withdrawals: withdrawals.length,
              openTickets: overview?.counts?.openTickets ?? tickets.length,
              webhooks: overview?.counts?.webhooks ?? webhooks.length,
              subAdmins: overview?.counts?.subAdmins ?? (subAdminsData?.subAdmins?.length ?? 0),
            }}
            subAdmins={(subAdminsData?.subAdmins ?? [])
              .filter((sa: any) => !sa?.isOwner && sa?.userId !== user.id)
              .map((sa: any) => ({
                userId: sa.userId,
                fullName: sa.fullName || sa.user?.fullName || 'Sub-Admin',
                email: sa.email || sa.user?.email || sa.userId,
                referralCode: sa.referralCode || '',
                referredUsersCount: Number(sa.referredUsersCount ?? 0),
                salesGhs: Number(sa.salesGhs ?? 0),
                commissionGhs: Number(sa.agentShareGhs ?? sa.totalCommissionGhs ?? 0),
                salesResetAt: sa.salesResetAt ?? null,
              }))}
            onResetComplete={async ({ message, ownerWallet: nextOwnerWallet }) => {
              if (nextOwnerWallet) {
                setOwnerWallet(nextOwnerWallet);
                onWalletUpdated?.(nextOwnerWallet);
              }
              setNotice(message);
              await refresh(true);
            }}
          />
        )}

        {/* CLEAR PARTICULAR SUB-ADMIN — Owner-Only Single Sub-Admin Reset */}
        {isOwner && tab === 'CLEAR_SUBADMIN' && (
          <ResetDashboardsTab
            mode="SINGLE_SUB_ADMIN"
            metrics={{
              totalNetworkSalesGhs: metrics.totalNetworkSalesGhs,
              businessShareGhs: metrics.businessShareGhs,
              commissionOwedGhs: metrics.commissionOwedGhs,
              outstandingGhs: metrics.outstandingGhs,
              customersCount: metrics.customersCount,
            }}
            counts={{
              bets: bets.length,
              deposits: deposits.length,
              withdrawals: withdrawals.length,
              openTickets: overview?.counts?.openTickets ?? tickets.length,
              webhooks: overview?.counts?.webhooks ?? webhooks.length,
              subAdmins: overview?.counts?.subAdmins ?? (subAdminsData?.subAdmins?.length ?? 0),
            }}
            subAdmins={(subAdminsData?.subAdmins ?? [])
              .filter((sa: any) => !sa?.isOwner && sa?.userId !== user.id)
              .map((sa: any) => ({
                userId: sa.userId,
                fullName: sa.fullName || sa.user?.fullName || 'Sub-Admin',
                email: sa.email || sa.user?.email || sa.userId,
                referralCode: sa.referralCode || '',
                referredUsersCount: Number(sa.referredUsersCount ?? 0),
                salesGhs: Number(sa.salesGhs ?? 0),
                commissionGhs: Number(sa.agentShareGhs ?? sa.totalCommissionGhs ?? 0),
                salesResetAt: sa.salesResetAt ?? null,
              }))}
            onResetComplete={async ({ message, ownerWallet: nextOwnerWallet }) => {
              if (nextOwnerWallet) {
                setOwnerWallet(nextOwnerWallet);
                onWalletUpdated?.(nextOwnerWallet);
              }
              setNotice(message);
              await refresh(true);
            }}
          />
        )}

        {/* PAYOUT LINK — Owner-Only WhatsApp Payout Link Configuration */}
        {isOwner && tab === 'PAYOUT_LINK' && (
          <AdminPayoutLinkTab
            initialContact={overview?.payoutContact ?? null}
            onSaved={async (nextContact, message) => {
              setOverview((prev: any) => (prev ? { ...prev, payoutContact: nextContact } : prev));
              setNotice(message);
              await refresh(true);
            }}
          />
        )}

        {/* REQUEST PAYOUT — Sub-Admin WhatsApp Payout Request */}
        {!isOwner && tab === 'REQUEST_PAYOUT' && (
          <RequestPayoutTab
            operatorName={overview?.operator?.fullName || user.fullName}
            operatorEmail={overview?.operator?.email || user.email}
            referralCode={refCode}
            commissionOwedGhs={metrics.commissionOwedGhs}
            paidOutGhs={metrics.paidOutGhs}
            outstandingGhs={metrics.outstandingGhs}
            payoutContact={overview?.payoutContact ?? null}
          />
        )}

        {/* LIVE MONEY — Owner-Only Sandbox Mode Switch & Real-Money Launch Control */}
        {isOwner && tab === 'REAL_MONEY' && (
          <div className="space-y-4">
            {/* Hero Mode Status Card */}
            <section
              className={`rounded-2xl border p-5 shadow-sm ${
                paymentApproval?.liveMtnMomoDepositsAllowed &&
                paymentApproval?.sandboxTestingDisabled
                  ? 'border-emerald-500/40 bg-emerald-950/90 text-white'
                  : 'border-red-500/30 bg-[#0F172A] text-white'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    Website Owner Control · {overview?.settings?.ownerEmail ?? user.email}
                  </div>
                  <h1 className="mt-1 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                    {paymentApproval?.liveMtnMomoDepositsAllowed &&
                    paymentApproval?.sandboxTestingDisabled
                      ? 'LIVE REAL-MONEY MODE IS ACTIVE'
                      : 'SANDBOX TESTING MODE IS ACTIVE'}
                  </h1>
                  <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-300">
                    {paymentApproval?.liveMtnMomoDepositsAllowed &&
                    paymentApproval?.sandboxTestingDisabled
                      ? 'Sandbox testing is disabled. STRIKEBET is accepting live Markup Pay MTN Mobile Money deposits (GHS) and real-money sportsbook wagers confirmed by verified webhooks.'
                      : 'Tick the master switch below and confirm your Ghana regulatory & payment approvals, then click Save to permanently disable sandbox testing and run STRIKEBET with real money.'}
                  </p>
                </div>
                <span
                  className={`rounded-lg px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide ${
                    paymentApproval?.liveMtnMomoDepositsAllowed &&
                    paymentApproval?.sandboxTestingDisabled
                      ? 'bg-emerald-500 text-neutral-950'
                      : 'bg-amber-400 text-neutral-950'
                  }`}
                >
                  {paymentApproval?.liveMtnMomoDepositsAllowed &&
                  paymentApproval?.sandboxTestingDisabled
                    ? 'REAL MONEY LIVE'
                    : 'SANDBOX MODE'}
                </span>
              </div>
            </section>

            {/* Primary Master Tick Box */}
            <section className="rounded-2xl border-2 border-red-600/35 bg-white p-5 shadow-sm dark:border-red-500/40 dark:bg-[#121216]">
              <label className="flex cursor-pointer items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-neutral-900 dark:text-white">
                    Disable Sandbox Testing Mode — Switch Site to Real Money (GHS)
                  </div>
                  <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    When ticked and saved, sandbox test deposits and the sandbox webhook simulator are disabled. All player deposits, bets, withdrawals, and live casino sessions operate strictly in live real-money mode using your live Markup Pay gateway and verified HMAC-SHA256 webhooks.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={complianceDraft.sandboxTestingDisabled}
                  onChange={(e) => toggleDisableSandboxMaster(e.target.checked)}
                  className="mt-1 h-5 w-5 shrink-0 accent-red-600"
                />
              </label>

              <div className="mt-4 grid grid-cols-1 gap-4 border-t border-neutral-200 pt-4 text-xs dark:border-neutral-800 md:grid-cols-2">
                {/* Left: Owner Approval Ticks */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-neutral-900 dark:text-white">
                      Required Owner &amp; Ghana Compliance Ticks
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setComplianceDirty(true);
                        setComplianceDraft((prev) => ({
                          ...prev,
                          sandboxTestingDisabled: true,
                          realMoneyBettingEnabled: true,
                          ghanaLicenseVerified: true,
                          markupPayApproved: true,
                          mtnMomoApproved: true,
                        }));
                      }}
                      className="rounded-md border border-neutral-300 px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      Tick All for Live Money
                    </button>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
                    <span>Gaming Commission of Ghana license verified</span>
                    <input
                      type="checkbox"
                      checked={complianceDraft.ghanaLicenseVerified}
                      onChange={(e) =>
                        updateComplianceField('ghanaLicenseVerified', e.target.checked)
                      }
                      className="h-4 w-4 accent-red-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
                    <span>Markup Pay live merchant account approved</span>
                    <input
                      type="checkbox"
                      checked={complianceDraft.markupPayApproved}
                      onChange={(e) =>
                        updateComplianceField('markupPayApproved', e.target.checked)
                      }
                      className="h-4 w-4 accent-red-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
                    <span>MTN Mobile Money (MoMo) collections approved</span>
                    <input
                      type="checkbox"
                      checked={complianceDraft.mtnMomoApproved}
                      onChange={(e) =>
                        updateComplianceField('mtnMomoApproved', e.target.checked)
                      }
                      className="h-4 w-4 accent-red-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
                    <span>Enable real-money sportsbook &amp; withdrawals</span>
                    <input
                      type="checkbox"
                      checked={complianceDraft.realMoneyBettingEnabled}
                      onChange={(e) =>
                        updateComplianceField('realMoneyBettingEnabled', e.target.checked)
                      }
                      className="h-4 w-4 accent-red-600"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
                    <span>Require KYC verification before live withdrawals</span>
                    <input
                      type="checkbox"
                      checked={complianceDraft.requireKycForWithdrawals}
                      onChange={(e) =>
                        updateComplianceField('requireKycForWithdrawals', e.target.checked)
                      }
                      className="h-4 w-4 accent-red-600"
                    />
                  </label>
                </div>

                {/* Right: Server Readiness & Audit Metadata */}
                <div className="space-y-3">
                  <div className="font-bold text-neutral-900 dark:text-white">
                    Live Payment Infrastructure Readiness
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Markup Pay API Keys</div>
                      <div
                        className={`mt-1 font-bold ${
                          paymentApproval?.markupPayCredentialsConfigured &&
                          paymentApproval?.markupPayKeyType === 'LIVE'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {paymentApproval?.markupPayCredentialsConfigured &&
                        paymentApproval?.markupPayKeyType === 'LIVE'
                          ? 'LIVE Keys Active'
                          : paymentApproval?.markupPayCredentialsConfigured
                            ? 'Test Keys Only'
                            : 'Not Configured'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Webhook Signing Secret</div>
                      <div
                        className={`mt-1 font-bold ${
                          paymentApproval?.webhookSecretConfigured
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {paymentApproval?.webhookSecretConfigured ? 'Configured' : 'Missing'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Wallet Credit Rule</div>
                      <div className="mt-1 font-bold text-emerald-600 dark:text-emerald-400">
                        Verified Webhook Only
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Sandbox Simulator</div>
                      <div className="mt-1 font-bold text-neutral-900 dark:text-white">
                        {paymentApproval?.sandboxTestingDisabled ? 'Disabled (Locked)' : 'Available'}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={complianceDraft.ghanaLicenseNumber}
                      onChange={(e) =>
                        updateComplianceField('ghanaLicenseNumber', e.target.value)
                      }
                      placeholder="Ghana Gaming Commission License Reference (optional)"
                      className="h-9 w-full rounded-lg border border-neutral-300 bg-transparent px-3 text-xs dark:border-neutral-700"
                    />
                    <input
                      type="text"
                      value={complianceDraft.paymentApprovalNote}
                      onChange={(e) =>
                        updateComplianceField('paymentApprovalNote', e.target.value)
                      }
                      placeholder="Owner launch note (saved to PostgreSQL audit log)"
                      className="h-9 w-full rounded-lg border border-neutral-300 bg-transparent px-3 text-xs dark:border-neutral-700"
                    />
                  </div>
                </div>
              </div>

              {paymentApproval && paymentApproval.missingRequirements.length > 0 && (
                <div className="mt-4 rounded-xl border border-amber-300/60 bg-amber-50/70 p-3.5 text-xs dark:border-amber-700/40 dark:bg-amber-950/20">
                  <div className="font-bold text-amber-900 dark:text-amber-300">
                    Remaining items before live real-money deposits unlock (
                    {paymentApproval.missingRequirements.length})
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-amber-800 dark:text-amber-200">
                    {paymentApproval.missingRequirements.map((req) => (
                      <li key={req}>{req}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <div className="text-[11px] text-neutral-500">
                  {complianceDirty
                    ? 'Unsaved changes — click Save to persist your live-money configuration to PostgreSQL.'
                    : overview?.settings?.paymentApprovalUpdatedAt
                      ? `Last saved to PostgreSQL: ${new Date(overview.settings.paymentApprovalUpdatedAt).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })} GMT`
                      : 'Changes are stored permanently in PostgreSQL and enforced across all server routes.'}
                </div>
                <button
                  type="button"
                  disabled={savingCompliance}
                  onClick={() => void saveComplianceGate()}
                  className={`h-11 rounded-xl px-6 text-xs font-extrabold text-white shadow-sm transition-colors disabled:opacity-60 ${
                    complianceDraft.sandboxTestingDisabled
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-[#0F172A] hover:bg-neutral-800 dark:bg-[#CA9A04] dark:text-neutral-950'
                  }`}
                >
                  {savingCompliance
                    ? 'Saving to PostgreSQL...'
                    : complianceDraft.sandboxTestingDisabled
                      ? 'Save & Activate Live Real Money'
                      : 'Save Sandbox Testing Mode'}
                </button>
              </div>
            </section>
          </div>
        )}

        {/* OWNER-ONLY MAINTENANCE CONTROL BOARD (Deposits & Withdrawals Locks + User Messages) */}
        {isOwner && tab === 'MAINTENANCE' && (
          <div className="space-y-4">
            {/* Live Maintenance Status Header */}
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                      maintenanceDraft.depositsLocked || maintenanceDraft.withdrawalsLocked
                        ? 'bg-red-600 text-white'
                        : 'bg-[#0F172A] text-white dark:bg-[#CA9A04] dark:text-neutral-950'
                    }`}
                  >
                    <Wrench className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Main Admin Maintenance Control Board
                    </div>
                    <h2 className="mt-0.5 text-lg font-extrabold tracking-tight text-neutral-900 dark:text-white">
                      Deposit &amp; Withdrawal Maintenance Locks
                    </h2>
                    <p className="mt-1 max-w-2xl text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                      Independently lock the Deposit side or Withdrawal side while performing gateway
                      upgrades, payout audits, or maintenance. Your custom message is displayed
                      immediately to players and enforced on the server.
                    </p>
                  </div>
                </div>

                {/* Live Status Badges & Quick Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                      maintenanceStatus?.depositsLocked
                        ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    }`}
                  >
                    {maintenanceStatus?.depositsLocked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                    Deposits: {maintenanceStatus?.depositsLocked ? 'LOCKED' : 'OPEN'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
                      maintenanceStatus?.withdrawalsLocked
                        ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    }`}
                  >
                    {maintenanceStatus?.withdrawalsLocked ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                    Withdrawals: {maintenanceStatus?.withdrawalsLocked ? 'LOCKED' : 'OPEN'}
                  </span>
                </div>
              </div>

              {/* Quick One-Click Preset Bar */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Quick Actions (updates toggles below — click Save to apply):
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMaintenanceDirty(true);
                      setMaintenanceDraft((prev) => ({
                        ...prev,
                        depositsLocked: true,
                        withdrawalsLocked: true,
                      }));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Lock Both Sides
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMaintenanceDirty(true);
                      setMaintenanceDraft((prev) => ({
                        ...prev,
                        depositsLocked: false,
                        withdrawalsLocked: false,
                      }));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    Unlock Both Sides
                  </button>
                </div>
              </div>
            </section>

            {/* Two-Column Independent Controls: Deposits vs Withdrawals */}
            <div className="grid gap-4 lg:grid-cols-2">
              {/* DEPOSIT SIDE CONTROL CARD */}
              <section
                className={`rounded-2xl border p-5 shadow-sm transition-colors ${
                  maintenanceDraft.depositsLocked
                    ? 'border-red-300 bg-red-50/40 dark:border-red-900/60 dark:bg-red-950/20'
                    : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                      Deposit Side Control
                    </div>
                    <h3 className="mt-0.5 text-base font-extrabold text-neutral-900 dark:text-white">
                      Deposits Maintenance Lock
                    </h3>
                  </div>
                  <span
                    className={`rounded-md px-2.5 py-1 text-[11px] font-extrabold uppercase ${
                      maintenanceDraft.depositsLocked
                        ? 'bg-red-600 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {maintenanceDraft.depositsLocked ? 'LOCKED' : 'OPEN'}
                  </span>
                </div>

                <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-[#17171d]">
                  <input
                    type="checkbox"
                    checked={maintenanceDraft.depositsLocked}
                    onChange={(e) => updateMaintenanceField('depositsLocked', e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-red-600"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-neutral-900 dark:text-white">
                      Lock Deposits for Maintenance
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                      When ticked and saved, all new deposit requests are blocked server-side and
                      the Deposit page displays your maintenance message below.
                    </p>
                  </div>
                </label>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="admin-deposit-maint-msg"
                      className="text-xs font-bold text-neutral-800 dark:text-neutral-200"
                    >
                      Message Shown to Users on Deposit Page
                    </label>
                    <span className="font-mono text-[11px] text-neutral-400">
                      {maintenanceDraft.depositsMaintenanceMessage.length}/500
                    </span>
                  </div>
                  <textarea
                    id="admin-deposit-maint-msg"
                    rows={4}
                    maxLength={500}
                    value={maintenanceDraft.depositsMaintenanceMessage}
                    onChange={(e) =>
                      updateMaintenanceField('depositsMaintenanceMessage', e.target.value)
                    }
                    placeholder="Explain why deposits are locked and what users should do (e.g., Mobile Money gateway upgrade in progress. Deposits will resume at 14:00 GMT. Your balance is safe.)"
                    className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-xs leading-relaxed text-neutral-900 outline-none focus:border-red-500 dark:border-neutral-700 dark:bg-[#17171d] dark:text-white"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      [
                        'MoMo Upgrade',
                        'Deposits are temporarily locked while we upgrade our MTN Mobile Money gateway for faster confirmations. Please check back in 30 minutes.',
                      ],
                      [
                        'Scheduled Maintenance',
                        'Deposits are paused for scheduled system maintenance. Your existing balance and open bets are safe—please try again shortly.',
                      ],
                      [
                        'Payment Audit',
                        'Deposits are temporarily paused while we complete a routine payment reconciliation check. Thank you for your patience.',
                      ],
                    ].map(([label, text]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => updateMaintenanceField('depositsMaintenanceMessage', text)}
                        className="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-[11px] font-semibold text-neutral-700 hover:border-red-400 hover:text-red-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
                      >
                        + {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live User Preview */}
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                    <span>User Preview (Deposit Page)</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-[11.5px] leading-relaxed">
                    {maintenanceDraft.depositsMaintenanceMessage.trim() ||
                      'Deposits are temporarily paused for scheduled maintenance. Please check back shortly.'}
                  </p>
                </div>
              </section>

              {/* WITHDRAWAL SIDE CONTROL CARD */}
              <section
                className={`rounded-2xl border p-5 shadow-sm transition-colors ${
                  maintenanceDraft.withdrawalsLocked
                    ? 'border-red-300 bg-red-50/40 dark:border-red-900/60 dark:bg-red-950/20'
                    : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                      Withdrawal Side Control
                    </div>
                    <h3 className="mt-0.5 text-base font-extrabold text-neutral-900 dark:text-white">
                      Withdrawals Maintenance Lock
                    </h3>
                  </div>
                  <span
                    className={`rounded-md px-2.5 py-1 text-[11px] font-extrabold uppercase ${
                      maintenanceDraft.withdrawalsLocked
                        ? 'bg-red-600 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {maintenanceDraft.withdrawalsLocked ? 'LOCKED' : 'OPEN'}
                  </span>
                </div>

                <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-[#17171d]">
                  <input
                    type="checkbox"
                    checked={maintenanceDraft.withdrawalsLocked}
                    onChange={(e) => updateMaintenanceField('withdrawalsLocked', e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-red-600"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-neutral-900 dark:text-white">
                      Lock Withdrawals for Maintenance
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                      When ticked and saved, all new withdrawal requests are blocked server-side and
                      the Withdraw page displays your maintenance message below.
                    </p>
                  </div>
                </label>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="admin-withdraw-maint-msg"
                      className="text-xs font-bold text-neutral-800 dark:text-neutral-200"
                    >
                      Message Shown to Users on Withdraw Page
                    </label>
                    <span className="font-mono text-[11px] text-neutral-400">
                      {maintenanceDraft.withdrawalsMaintenanceMessage.length}/500
                    </span>
                  </div>
                  <textarea
                    id="admin-withdraw-maint-msg"
                    rows={4}
                    maxLength={500}
                    value={maintenanceDraft.withdrawalsMaintenanceMessage}
                    onChange={(e) =>
                      updateMaintenanceField('withdrawalsMaintenanceMessage', e.target.value)
                    }
                    placeholder="Explain why withdrawals are locked and what users should do (e.g., Payout channel maintenance underway. Your balance is safe—withdrawals resume shortly.)"
                    className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-xs leading-relaxed text-neutral-900 outline-none focus:border-red-500 dark:border-neutral-700 dark:bg-[#17171d] dark:text-white"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      [
                        'Payout Maintenance',
                        'Withdrawals are temporarily paused for payout channel maintenance. Your funds are 100% safe and withdrawals will resume shortly.',
                      ],
                      [
                        'MoMo / Bank Upgrade',
                        'We are upgrading our Mobile Money & Bank payout service to speed up settlements. Please check back soon to submit your withdrawal.',
                      ],
                      [
                        'Settlement Review',
                        'Withdrawals are briefly locked while our finance team completes scheduled payout reconciliation. Already-submitted withdrawals are unaffected.',
                      ],
                    ].map(([label, text]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() =>
                          updateMaintenanceField('withdrawalsMaintenanceMessage', text)
                        }
                        className="rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-[11px] font-semibold text-neutral-700 hover:border-red-400 hover:text-red-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
                      >
                        + {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live User Preview */}
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
                    <span>User Preview (Withdraw Page)</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-[11.5px] leading-relaxed">
                    {maintenanceDraft.withdrawalsMaintenanceMessage.trim() ||
                      'Withdrawals are temporarily paused for scheduled maintenance. Your balance is safe—please try again shortly.'}
                  </p>
                </div>
              </section>
            </div>

            {/* Save Bar */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-5 py-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
                {maintenanceDirty ? (
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    Unsaved changes — click Save Maintenance Controls to apply immediately across the site.
                  </span>
                ) : maintenanceStatus?.maintenanceUpdatedAt ? (
                  <span>
                    Last saved to PostgreSQL:{' '}
                    {new Date(maintenanceStatus.maintenanceUpdatedAt).toLocaleString('en-GB', {
                      timeZone: 'Africa/Accra',
                    })}{' '}
                    GMT
                    {maintenanceStatus.maintenanceUpdatedBy
                      ? ` by ${maintenanceStatus.maintenanceUpdatedBy}`
                      : ''}
                  </span>
                ) : (
                  <span>
                    All maintenance locks and user notices are saved to PostgreSQL and enforced server-side.
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={savingMaintenance}
                onClick={() => void saveMaintenanceControls()}
                className="h-11 rounded-xl bg-red-600 px-6 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                {savingMaintenance ? 'Saving to PostgreSQL...' : 'Save Maintenance Controls'}
              </button>
            </section>
          </div>
        )}

        {/* OVERVIEW — Faithfully Matched Reference Layout */}
        {tab === 'OVERVIEW' && (
          <div className="space-y-4">
            {isOwner && (maintenanceStatus?.depositsLocked || maintenanceStatus?.withdrawalsLocked) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <div className="flex items-center gap-2 font-semibold">
                  <Lock className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>
                    Maintenance Lock Active:{' '}
                    {[
                      maintenanceStatus.depositsLocked ? 'Deposits LOCKED' : null,
                      maintenanceStatus.withdrawalsLocked ? 'Withdrawals LOCKED' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('MAINTENANCE')}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-700"
                >
                  Manage Maintenance
                </button>
              </div>
            )}
            {/* Dark Hero Referral Link Card */}
            <section className="rounded-2xl bg-[#0F172A] p-5 text-white shadow-[0_8px_24px_rgba(15,23,42,0.18)]">
              <h1 className="text-base font-bold tracking-tight">Your referral link</h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Your own operator link. Customers who register through it are attributed to you.
              </p>

              <div className="mt-4 overflow-x-auto rounded-xl bg-white/10 px-3.5 py-3 font-mono text-xs text-slate-100">
                {referralUrl}
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void copyReferralLink()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white text-xs font-bold text-slate-900 transition hover:bg-slate-100"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Copy link
                    </>
                  )}
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#07A44E] text-xs font-bold text-white transition hover:bg-[#068c42]"
                >
                  <Share2 className="h-4 w-4" />
                  Share on WhatsApp
                </a>
              </div>
            </section>

            {/* 2×3 KPI Metric Grid */}
            <section className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {metrics.platformSharePercent}% business share
                </div>
                <div className="mt-1.5 font-sans text-2xl font-extrabold tracking-tight tabular-nums text-[#CA9A04]">
                  {formatCedi(metrics.businessShareGhs)}
                </div>
                <div className="mt-1.5 text-[11px] leading-snug text-neutral-400">
                  Platform management fee, summed
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Total network sales
                </div>
                <div className="mt-1.5 font-sans text-2xl font-extrabold tracking-tight tabular-nums text-neutral-900 dark:text-white">
                  {formatCedi(metrics.totalNetworkSalesGhs)}
                </div>
                <div className="mt-1.5 text-[11px] leading-snug text-neutral-400">
                  All referred-customer deposits
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  {metrics.agentSharePercent}% commission owed
                </div>
                <div className="mt-1.5 font-sans text-2xl font-extrabold tracking-tight tabular-nums text-neutral-900 dark:text-white">
                  {formatCedi(metrics.commissionOwedGhs)}
                </div>
                <div className="mt-1.5 text-[11px] leading-snug text-neutral-400">
                  Earned by sub-admins
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Paid out
                </div>
                <div className="mt-1.5 font-sans text-2xl font-extrabold tracking-tight tabular-nums text-neutral-900 dark:text-white">
                  {formatCedi(metrics.paidOutGhs)}
                </div>
                <div className="mt-1.5 text-[11px] leading-snug text-neutral-400">
                  Settled to sub-admins
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Outstanding
                </div>
                <div className="mt-1.5 font-sans text-2xl font-extrabold tracking-tight tabular-nums text-neutral-900 dark:text-white">
                  {formatCedi(metrics.outstandingGhs)}
                </div>
                <div className="mt-1.5 text-[11px] leading-snug text-neutral-400">
                  Commission not yet paid
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-100 bg-white p-4 shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Customers
                </div>
                <div className="mt-1.5 font-sans text-2xl font-extrabold tracking-tight tabular-nums text-neutral-900 dark:text-white">
                  {metrics.customersCount.toLocaleString()}
                </div>
                <div className="mt-1.5 text-[11px] leading-snug text-neutral-400">
                  {isOwner ? 'Across all sub-admins' : 'Attributed to your link'}
                </div>
              </div>
            </section>

            {/* 3-Column Compact Sales Strip */}
            <section className="grid grid-cols-3 gap-2.5">
              {[
                ['Sales today', metrics.salesTodayGhs],
                ['Last 7 days', metrics.sales7DaysGhs],
                ['Last 30 days', metrics.sales30DaysGhs],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="rounded-2xl border border-neutral-100 bg-white px-3 py-3.5 text-center shadow-[0_2px_14px_rgba(15,23,42,0.06)] dark:border-neutral-800 dark:bg-[#121216]"
                >
                  <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    {label}
                  </div>
                  <div className="mt-1 font-sans text-sm font-extrabold tracking-tight tabular-nums text-neutral-900 sm:text-base dark:text-white">
                    {formatCedi(Number(val))}
                  </div>
                </div>
              ))}
            </section>

            {/* Network Sales Line Chart */}
            <NetworkSalesChart series={overview?.dailySeries ?? []} />

            {/* Main Admin: Complete Sales Breakdown Across Every Sub-Admin */}
            {isOwner && (
              <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3.5 dark:border-neutral-800">
                  <div>
                    <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                      All Sub-Admins Sales Breakdown
                    </h2>
                    <p className="text-[11px] text-neutral-500">
                      Live deposit sales attributed to every Sub-Admin across the platform (auto-updates every 15s).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void refresh()}
                      className="rounded-lg border border-neutral-200 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      Refresh Sales
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('SUBADMINS')}
                      className="rounded-lg bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      Manage Sub-Admins
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="border-b border-neutral-200 bg-neutral-50/70 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/40">
                      <tr>
                        <th className="px-4 py-2.5">Sub-Admin / Code</th>
                        <th className="px-3 py-2.5 text-right">Assigned Users</th>
                        <th className="px-3 py-2.5 text-right">Deposits</th>
                        <th className="px-3 py-2.5 text-right">Today</th>
                        <th className="px-3 py-2.5 text-right">7 Days</th>
                        <th className="px-3 py-2.5 text-right">Total Sales</th>
                        <th className="px-3 py-2.5 text-right">{metrics.agentSharePercent}% Share</th>
                        <th className="px-3 py-2.5 text-right">{metrics.platformSharePercent}% Platform</th>
                        <th className="px-4 py-2.5 text-right">Last Deposit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {(overview?.subAdminSales ?? []).length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-4 py-6 text-center text-neutral-500">
                            No sub-admins registered yet. Promote a user by Gmail in the Sub-Admins tab.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {(overview?.subAdminSales ?? []).map((sa: any) => (
                            <tr key={sa.userId} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/30">
                              <td className="px-4 py-3">
                                <div className="font-semibold text-neutral-900 dark:text-white">
                                  {sa.fullName || 'Sub-Admin'}
                                  {sa.isOwner && (
                                    <span className="ml-1.5 rounded bg-[#CA9A04]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#9A7400]">
                                      OWNER
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-neutral-500">
                                  {sa.email || '—'} · <span className="font-mono">{sa.referralCode}</span>
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right font-mono">{sa.referredUsersCount ?? 0}</td>
                              <td className="px-3 py-3 text-right font-mono">{sa.verifiedDepositsCount ?? 0}</td>
                              <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                {formatCedi(sa.salesTodayGhs ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono tabular-nums">
                                {formatCedi(sa.sales7DaysGhs ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                                {formatCedi(sa.salesGhs ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                {formatCedi(sa.agentShareGhs ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono tabular-nums text-[#CA9A04]">
                                {formatCedi(sa.platformShareGhs ?? 0)}
                              </td>
                              <td className="px-4 py-3 text-right text-[11px] text-neutral-500">
                                {sa.lastDepositAt
                                  ? new Date(sa.lastDepositAt).toLocaleString('en-GB', {
                                      day: '2-digit',
                                      month: 'short',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : 'No deposits yet'}
                              </td>
                            </tr>
                          ))}
                          {overview?.directSalesSummary && (overview.directSalesSummary.totalSalesGhs > 0 || overview.directSalesSummary.assignedUsersCount > 0) && (
                            <tr className="bg-neutral-50/50 dark:bg-neutral-900/20">
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-neutral-700 dark:text-neutral-200">
                                  Direct / Unassigned Customers
                                </div>
                                <div className="text-[11px] text-neutral-500">
                                  Main Admin direct traffic (no referral code)
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {overview.directSalesSummary.assignedUsersCount}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono">
                                {overview.directSalesSummary.verifiedDepositsCount}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatCedi(overview.directSalesSummary.salesTodayGhs)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                {formatCedi(overview.directSalesSummary.sales7DaysGhs)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums">
                                {formatCedi(overview.directSalesSummary.totalSalesGhs)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-neutral-400">—</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#CA9A04]">
                                {formatCedi(overview.directSalesSummary.totalSalesGhs)}
                              </td>
                              <td className="px-4 py-2.5 text-right text-[11px] text-neutral-500">Platform 100%</td>
                            </tr>
                          )}
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Live Deposit Sales Feed (Main Admin sees all with assigned admin badge; Sub-Admin sees their own assigned customers' deposits) */}
            <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3.5 dark:border-neutral-800">
                <div>
                  <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                    {isOwner
                      ? 'Recent Deposit Sales Across All Admins'
                      : 'Recent Deposit Sales from Your Assigned Users'}
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    {isOwner
                      ? 'Every verified customer deposit appears here immediately with the assigned Sub-Admin.'
                      : 'Every verified deposit made by a customer assigned to your link appears here immediately.'}
                  </p>
                </div>
                <span className="rounded-lg bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  {metrics.verifiedDepositsCount ?? (overview?.recentDepositSales?.length ?? 0)} verified deposits
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50/70 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/40">
                    <tr>
                      <th className="px-4 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Reference</th>
                      {isOwner && <th className="px-3 py-2.5">Assigned Admin</th>}
                      <th className="px-3 py-2.5 text-right">Deposit Sale</th>
                      <th className="px-3 py-2.5 text-right">
                        {isOwner ? 'Sub-Admin Share' : `Your Share (${metrics.agentSharePercent}%)`}
                      </th>
                      <th className="px-4 py-2.5 text-right">Date &amp; Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {(overview?.recentDepositSales ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={isOwner ? 6 : 5} className="px-4 py-6 text-center text-neutral-500">
                          {isOwner
                            ? 'No verified deposit sales recorded yet.'
                            : 'No verified deposits from your assigned customers yet. Share your referral link above.'}
                        </td>
                      </tr>
                    ) : (
                      (overview?.recentDepositSales ?? []).map((dep: any) => (
                        <tr key={dep.id} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/30">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-neutral-900 dark:text-white">
                              {dep.userFullName}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              {dep.userEmail || dep.userAccountId}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                            {dep.reference}
                          </td>
                          {isOwner && (
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-neutral-900 dark:text-white">
                                {dep.assignedAdminName}
                              </div>
                              <div className="font-mono text-[10px] text-neutral-500">
                                {dep.assignedAdminCode || 'DIRECT'}
                                {dep.assignedAdminEmail ? ` · ${dep.assignedAdminEmail}` : ''}
                              </div>
                            </td>
                          )}
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                            {formatCedi(dep.amountGhs)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {dep.isDirectPlatform ? '—' : formatCedi(dep.agentShareGhs ?? 0)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[11px] text-neutral-500">
                            {dep.verifiedAt
                              ? new Date(dep.verifiedAt).toLocaleString('en-GB', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* USERS (with search, registration date, balances, and Sub-Admin controls) */}
        {tab === 'USERS' && (() => {
          const q = userSearch.trim().toLowerCase();
          const filteredUsers = !q
            ? users
            : users.filter(
                (u) =>
                  String(u.fullName ?? '').toLowerCase().includes(q) ||
                  String(u.email ?? '').toLowerCase().includes(q) ||
                  String(u.accountId ?? '').toLowerCase().includes(q) ||
                  String(u.phone ?? '').toLowerCase().includes(q)
              );
          return (
          <div className="space-y-3">
            {isOwner && (
              <form
                onSubmit={promoteUserByEmail}
                className="flex flex-col gap-2.5 rounded-2xl border border-[#E41827]/25 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-[#E41827]/35 dark:bg-[#121216]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-900 dark:text-white">
                    <UserCheck className="h-4 w-4 text-[#E41827]" />
                    Promote User to Sub-Admin by Gmail
                  </div>
                  <p className="mt-0.5 text-[11px] text-neutral-500">
                    Enter any registered user&apos;s Gmail address and click Make Admin to upgrade them to Sub-Admin.
                  </p>
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                  <input
                    type="email"
                    required
                    value={promoteEmailInput}
                    onChange={(e) => setPromoteEmailInput(e.target.value)}
                    placeholder="user@gmail.com"
                    className="h-10 w-full min-w-[240px] rounded-xl border border-neutral-300 bg-neutral-50 px-3 text-xs text-neutral-900 placeholder-neutral-400 focus:border-[#E41827] focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={promotingByEmail}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#E41827] px-4 text-xs font-bold text-white transition hover:bg-[#c81220] disabled:opacity-60"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    {promotingByEmail ? 'Promoting...' : 'Make Admin'}
                  </button>
                </div>
              </form>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by name, email, account ID, or phone..."
                className="w-full max-w-md rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs text-neutral-900 placeholder-neutral-400 focus:border-[#CA9A04] focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-white"
              />
              <div className="text-xs font-semibold text-neutral-500">
                Showing <span className="font-mono text-neutral-900 dark:text-white">{filteredUsers.length}</span> of{' '}
                <span className="font-mono text-neutral-900 dark:text-white">{users.length}</span> registered users
              </div>
            </div>
            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                    <tr>
                      <th className="px-4 py-3">Account ID</th>
                      <th className="px-3 py-3">User</th>
                      <th className="px-3 py-3">Registered</th>
                      <th className="px-3 py-3">Role / KYC</th>
                      <th className="px-3 py-3 text-right">Wallet / Deposits</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
                          {q ? `No registered users match "${userSearch}".` : 'No users found in this scope yet.'}
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => (
                        <tr key={u.id}>
                          <td className="px-4 py-3 font-mono">{u.accountId}</td>
                          <td className="px-3 py-3">
                            <div className="font-semibold">
                              {u.fullName}{' '}
                              {u.isOwner && (
                                <span className="ml-1 rounded bg-[#CA9A04]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#9A7400] dark:text-[#FACC15]">
                                  OWNER
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-neutral-500">{u.email}</div>
                            {u.phone && <div className="text-[10px] text-neutral-400">{u.phone}</div>}
                          </td>
                          <td className="px-3 py-3 text-[11px] text-neutral-500">
                            {u.createdAt
                              ? new Date(u.createdAt).toLocaleString('en-GB', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-semibold">{u.role}</div>
                            <div className="text-[11px] text-neutral-500">
                              {u.status} · KYC: {u.kycStatus}
                              {u.subAdminProfile ? ` · ${u.subAdminProfile.referralCode}` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-neutral-900 dark:text-white">
                              {formatGhs(u.wallet?.availableBalance ?? 0)}
                            </div>
                            <div className="text-[10px] text-neutral-500">
                              Dep: {formatGhs(u.wallet?.totalDeposits ?? 0)}
                            </div>
                          </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-2">
                            {isOwner && !u.isOwner && u.role === 'USER' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPromoteTarget(u);
                                  setPromotePerms(ALL_SUB_ADMIN_PERMISSIONS.map(([k]) => k));
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                Make Sub-Admin
                              </button>
                            )}
                            {isOwner && !u.isOwner && u.role === 'SUB_ADMIN' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPromoteTarget(u);
                                    setPromotePerms(
                                      u.subAdminProfile?.permissions ??
                                        ALL_SUB_ADMIN_PERMISSIONS.map(([k]) => k)
                                    );
                                  }}
                                  className="font-semibold text-[#CA9A04] hover:underline"
                                >
                                  Permissions
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiFetch(`/api/admin/users/${u.id}/role`, {
                                          method: 'POST',
                                          body: JSON.stringify({ role: 'USER' }),
                                        }),
                                      `${u.email} returned to standard user role.`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 font-semibold text-neutral-600 hover:underline dark:text-neutral-300"
                                >
                                  <UserMinus className="h-3.5 w-3.5" />
                                  Remove Sub-Admin
                                </button>
                              </>
                            )}
                            {isOwner && u.kycStatus === 'PENDING' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiFetch(`/api/admin/users/${u.id}/status`, {
                                        method: 'POST',
                                        body: JSON.stringify({ kycStatus: 'VERIFIED' }),
                                      }),
                                    `KYC approved for ${u.email}`
                                  )
                                }
                                className="font-semibold text-emerald-600 hover:underline"
                              >
                                Approve KYC
                              </button>
                            )}
                            {isOwner && !u.isOwner && (
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiFetch(`/api/admin/users/${u.id}/status`, {
                                        method: 'POST',
                                        body: JSON.stringify({
                                          status: u.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
                                        }),
                                      }),
                                    `Account status updated for ${u.email}`
                                  )
                                }
                                className="font-semibold text-red-600 hover:underline"
                              >
                                {u.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          );
        })()}

        {/* DEPOSITS & PAYMENT TRANSACTION HISTORY */}
        {tab === 'DEPOSITS' && (() => {
          const filteredDeposits =
            depositFilter === 'ALL'
              ? deposits
              : depositFilter === 'PENDING'
                ? deposits.filter((d) => d.status === 'PENDING' || d.status === 'INITIATED')
                : deposits.filter((d) => d.status === depositFilter);
          const totalVerified =
            depositSummary?.totalVerifiedGhs ??
            deposits
              .filter((d) => d.status === 'VERIFIED')
              .reduce((sum, d) => sum + d.amountGhs, 0);
          const verifiedCount =
            depositSummary?.verifiedCount ?? deposits.filter((d) => d.status === 'VERIFIED').length;
          const pendingCount =
            depositSummary?.pendingCount ??
            deposits.filter((d) => d.status === 'PENDING' || d.status === 'INITIATED').length;
          const failedCount =
            depositSummary?.failedCount ?? deposits.filter((d) => d.status === 'FAILED').length;

          return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-[11px] font-medium text-neutral-500">Total Verified Deposits</div>
                <div className="mt-1 font-mono text-base font-bold text-emerald-600 tabular-nums">
                  {formatCedi(totalVerified)}
                </div>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-[11px] font-medium text-neutral-500">Verified</div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums">{verifiedCount}</div>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-[11px] font-medium text-neutral-500">Pending</div>
                <div className="mt-1 font-mono text-base font-bold text-amber-600 tabular-nums">{pendingCount}</div>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="text-[11px] font-medium text-neutral-500">Failed</div>
                <div className="mt-1 font-mono text-base font-bold text-red-600 tabular-nums">{failedCount}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', 'VERIFIED', 'PENDING', 'FAILED'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setDepositFilter(statusKey)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    depositFilter === statusKey
                      ? 'bg-[#0F172A] text-white dark:bg-[#CA9A04] dark:text-black'
                      : 'border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-300'
                  }`}
                >
                  {statusKey === 'ALL'
                    ? `All (${deposits.length})`
                    : statusKey === 'VERIFIED'
                      ? `Verified (${verifiedCount})`
                      : statusKey === 'PENDING'
                        ? `Pending (${pendingCount})`
                        : `Failed (${failedCount})`}
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <strong>Webhook-Only Deposit Settlement:</strong> Deposits are credited only after a
              cryptographically verified Markup Pay webhook confirms payment. Uploaded screenshots
              or manual admin approvals cannot credit user wallets. Sandbox deposits can be tested
              below using signed sandbox webhooks.
            </div>

            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                    <tr>
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-3 py-3">User</th>
                      <th className="px-3 py-3">Provider / Mode</th>
                      <th className="px-3 py-3 text-right">Amount</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Date</th>
                      <th className="px-4 py-3 text-right">Status / Sandbox Webhook</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {filteredDeposits.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-neutral-500">
                          No deposit records match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredDeposits.map((d) => (
                        <tr key={d.id}>
                          <td className="px-4 py-3 font-mono">
                            <div>{d.reference}</div>
                            {d.providerReference && (
                              <div className="text-[10px] text-neutral-400">{d.providerReference}</div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div>{d.userEmail}</div>
                            {d.phone && <div className="text-[10px] text-neutral-400">{d.phone}</div>}
                          </td>
                          <td className="px-3 py-3">
                            {d.providerCode} · {d.mode}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            {formatCedi(d.amountGhs)}
                          </td>
                          <td className="px-3 py-3">
                            <div
                              className={`font-semibold ${
                                d.status === 'VERIFIED'
                                  ? 'text-emerald-600'
                                  : d.status === 'FAILED'
                                    ? 'text-red-600'
                                    : 'text-amber-600'
                              }`}
                            >
                              {d.status}
                            </div>
                            {d.statusMessage && (
                              <div className="max-w-[220px] truncate text-[10px] text-neutral-500" title={d.statusMessage}>
                                {d.statusMessage}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-[11px] text-neutral-500">
                            {new Date(d.createdAt).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="px-4 py-3 text-right space-x-2">
                            {d.status !== 'VERIFIED' && d.status !== 'FAILED' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(async () => {
                                    const res = await apiFetch<{ message: string }>(
                                      `/api/payments/deposits/${d.id}/verify`,
                                      { method: 'POST' }
                                    );
                                    setNotice(res.message);
                                  }, `Status check completed for ${d.reference}.`)
                                }
                                className="font-semibold text-[#CA9A04] hover:underline"
                              >
                                Check Status
                              </button>
                            )}
                            {d.mode === 'SANDBOX' && d.status !== 'VERIFIED' && d.status !== 'FAILED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiFetch(`/api/admin/deposits/${d.id}/sandbox-webhook`, {
                                          method: 'POST',
                                          body: JSON.stringify({ outcome: 'SUCCESS' }),
                                        }),
                                      `Signed sandbox webhook confirmed ${d.reference} and credited wallet.`
                                    )
                                  }
                                  className="font-semibold text-emerald-600 hover:underline"
                                >
                                  Send Signed Sandbox Webhook
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiFetch(`/api/admin/deposits/${d.id}/sandbox-webhook`, {
                                          method: 'POST',
                                          body: JSON.stringify({ outcome: 'FAILED' }),
                                        }),
                                      `Signed sandbox failure webhook recorded for ${d.reference}.`
                                    )
                                  }
                                  className="font-semibold text-red-600 hover:underline"
                                >
                                  Simulate Fail
                                </button>
                              </>
                            )}
                            {d.mode === 'LIVE' && d.status !== 'VERIFIED' && d.status !== 'FAILED' && (
                              <span className="text-[11px] text-neutral-400">
                                Awaiting Provider Webhook
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
                <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  Payment & Ledger Transaction History ({adminTransactions.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                    <tr>
                      <th className="px-4 py-3">Tx Ref</th>
                      <th className="px-3 py-3">User</th>
                      <th className="px-3 py-3">Type</th>
                      <th className="px-3 py-3 text-right">Amount</th>
                      <th className="px-3 py-3 text-right">Balance After</th>
                      <th className="px-3 py-3">Description</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {adminTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-neutral-500">
                          No ledger transactions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      adminTransactions.slice(0, 50).map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-4 py-2.5 font-mono">{tx.reference}</td>
                          <td className="px-3 py-2.5">{tx.userEmail}</td>
                          <td className="px-3 py-2.5 font-semibold">{tx.type}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatCedi(tx.amountGhs)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatCedi(tx.balanceAfterGhs)}
                          </td>
                          <td className="px-3 py-2.5 text-neutral-500">{tx.description}</td>
                          <td className="px-4 py-2.5 text-[11px] text-neutral-500">
                            {new Date(tx.createdAt).toLocaleString('en-GB', {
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
            </div>
          </div>
          );
        })()}

        {tab === 'WITHDRAWALS' && (
          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                  <tr>
                    <th className="px-4 py-3">Ref</th>
                    <th className="px-3 py-3">User</th>
                    <th className="px-3 py-3">Destination</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {withdrawals.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
                        No withdrawal requests yet.
                      </td>
                    </tr>
                  ) : (
                    withdrawals.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-3 font-mono">{w.reference}</td>
                        <td className="px-3 py-3">{w.userEmail}</td>
                        <td className="px-3 py-3">
                          {w.providerCode} · {w.accountDetails}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {formatCedi(w.amountGhs)}
                        </td>
                        <td className="px-3 py-3 font-semibold">{w.status}</td>
                        <td className="px-4 py-3 text-right space-x-2">
                          {w.status === 'PENDING_REVIEW' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiFetch(`/api/admin/withdrawals/${w.id}/decision`, {
                                        method: 'POST',
                                        body: JSON.stringify({ decision: 'APPROVE' }),
                                      }),
                                    `Withdrawal ${w.reference} approved.`
                                  )
                                }
                                className="font-semibold text-emerald-600 hover:underline"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiFetch(`/api/admin/withdrawals/${w.id}/decision`, {
                                        method: 'POST',
                                        body: JSON.stringify({ decision: 'REJECT' }),
                                      }),
                                    `Withdrawal ${w.reference} rejected and refunded.`
                                  )
                                }
                                className="font-semibold text-red-600 hover:underline"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'BETS' && (
          <AdminBetsManager onMutated={() => void refresh()} />
        )}

        {tab === 'SUBADMINS' && subAdminsData && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {isOwner && (
              <div className="space-y-4 lg:col-span-4">
                <form
                  onSubmit={promoteUserByEmail}
                  className="space-y-3 rounded-2xl border border-[#E41827]/30 bg-white p-5 text-xs shadow-sm dark:border-[#E41827]/40 dark:bg-[#121216]"
                >
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-[#E41827]" />
                    <h2 className="text-sm font-bold">Make Existing User a Sub-Admin</h2>
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    Enter a registered user&apos;s Gmail address and click <strong>Make Admin</strong> to immediately promote them to Sub-Admin ({metrics.agentSharePercent}/{metrics.platformSharePercent} split).
                  </p>
                  <input
                    type="email"
                    required
                    placeholder="Enter user's Gmail address (e.g. name@gmail.com)"
                    value={promoteEmailInput}
                    onChange={(e) => setPromoteEmailInput(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 focus:border-[#E41827] focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <button
                    type="submit"
                    disabled={promotingByEmail}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#E41827] font-bold text-white transition hover:bg-[#c81220] disabled:opacity-60"
                  >
                    <UserCheck className="h-4 w-4" />
                    {promotingByEmail ? 'Making Sub-Admin...' : 'Make Admin'}
                  </button>
                </form>

                <form
                  onSubmit={createSubAdmin}
                  className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
                >
                  <h2 className="text-sm font-bold">
                    Create New Sub-Admin ({metrics.agentSharePercent}/{metrics.platformSharePercent} Split)
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    Create a brand-new Sub-Admin login if the person does not have an account yet.
                  </p>
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={saName}
                    onChange={(e) => setSaName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Email address"
                    value={saEmail}
                    onChange={(e) => setSaEmail(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    placeholder="Initial password (8+ chars)"
                    value={saPassword}
                    onChange={(e) => setSaPassword(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <button
                    type="submit"
                    className="h-10 w-full rounded-lg bg-[#0F172A] font-semibold text-white hover:bg-slate-800"
                  >
                    Create Sub-Admin Account
                  </button>
                </form>
              </div>
            )}

            <div
              className={`space-y-4 ${
                isOwner ? 'lg:col-span-8' : 'lg:col-span-12'
              }`}
            >
              {isOwner && subAdminsData.totals && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['All Sub-Admin Sales', formatCedi(subAdminsData.totals.totalSalesGhs ?? 0)],
                    ['Sales Today', formatCedi(subAdminsData.totals.salesTodayGhs ?? 0)],
                    ['Verified Deposits', String(subAdminsData.totals.verifiedDepositsCount ?? 0)],
                    ['Commission Owed', formatCedi(subAdminsData.totals.outstandingGhs ?? 0)],
                  ].map(([label, val]) => (
                    <div
                      key={String(label)}
                      className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
                    >
                      <div className="text-[11px] text-neutral-500">{label}</div>
                      <div className="mt-1 font-mono text-sm font-extrabold tabular-nums text-neutral-900 dark:text-white">
                        {val}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                      <tr>
                        <th className="px-4 py-3">Operator / Code</th>
                        <th className="px-3 py-3 text-right">Users</th>
                        <th className="px-3 py-3 text-right">Deposits</th>
                        <th className="px-3 py-3 text-right">Today</th>
                        <th className="px-3 py-3 text-right">Total Sales</th>
                        <th className="px-3 py-3 text-right">Paid</th>
                        <th className="px-3 py-3 text-right">Outstanding</th>
                        {isOwner && <th className="px-4 py-3 text-right">Payout</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {subAdminsData.subAdmins.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-6 text-center text-neutral-500">
                            No sub-admins yet.
                          </td>
                        </tr>
                      ) : (
                        subAdminsData.subAdmins.map((sa: any) => (
                          <tr key={sa.userId}>
                            <td className="px-4 py-3">
                              <div className="font-semibold">
                                {sa.fullName}
                                {sa.isOwner && (
                                  <span className="ml-1.5 rounded bg-[#CA9A04]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#9A7400]">
                                    OWNER
                                  </span>
                                )}
                              </div>
                              {sa.email && (
                                <div className="text-[11px] text-neutral-500">{sa.email}</div>
                              )}
                              <div className="font-mono text-[11px] text-neutral-500">
                                {sa.referralCode} · {sa.status}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-mono">
                              {sa.referredUsersCount}
                            </td>
                            <td className="px-3 py-3 text-right font-mono">
                              {sa.verifiedDepositsCount ?? 0}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatCedi(sa.salesTodayGhs ?? 0)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold tabular-nums">
                              {formatCedi(sa.salesGhs)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatCedi(sa.paidOutGhs ?? 0)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                              {formatCedi(sa.outstandingGhs ?? 0)}
                            </td>
                            {isOwner && (
                              <td className="px-4 py-3 text-right">
                                {(sa.outstandingGhs ?? 0) > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runAction(
                                        () =>
                                          apiFetch(
                                            `/api/admin/sub-admins/${sa.userId}/settle-commissions`,
                                            { method: 'POST' }
                                          ),
                                        `Outstanding commissions settled for ${sa.fullName}.`
                                      )
                                    }
                                    className="rounded-lg bg-[#07A44E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#068c42]"
                                  >
                                    Mark Paid Out
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {isOwner && tab === 'ODDS' && oddsConfig && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-4 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div>
                <div className="font-semibold">Independent Poisson Odds Engine</div>
                <p className="text-neutral-500">
                  Global margin {oddsConfig.globalMarginPercent}% · Independent generation{' '}
                  {oddsConfig.useIndependentOdds ? 'Enabled' : 'Disabled'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void runAction(
                    () =>
                      apiFetch('/api/admin/odds-config', {
                        method: 'PUT',
                        body: JSON.stringify({
                          useIndependentOdds: !oddsConfig.useIndependentOdds,
                        }),
                      }),
                    'Odds engine mode updated.'
                  )
                }
                className="h-9 rounded-lg bg-red-600 px-4 font-semibold text-white"
              >
                Toggle Engine Mode
              </button>
            </div>
            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                  <tr>
                    <th className="px-4 py-3">Market</th>
                    <th className="px-3 py-3 text-right">Margin</th>
                    <th className="px-3 py-3 text-right">Min / Max Odds</th>
                    <th className="px-4 py-3 text-right">Availability</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {oddsConfig.markets.map((m: any) => (
                    <tr key={m.key}>
                      <td className="px-4 py-3 font-semibold">{m.label}</td>
                      <td className="px-3 py-3 text-right font-mono">{m.marginPercent}%</td>
                      <td className="px-3 py-3 text-right font-mono">
                        {m.minOdds} / {m.maxOdds}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () =>
                                apiFetch('/api/admin/odds-config', {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    markets: [{ key: m.key, enabled: !m.enabled }],
                                  }),
                                }),
                              `${m.label} ${m.enabled ? 'disabled' : 'enabled'}.`
                            )
                          }
                          className="font-semibold text-red-600 hover:underline"
                        >
                          {m.enabled ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {isOwner && tab === 'GATEWAYS' && (
          <div className="space-y-4">
            {paymentApproval && (
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
                  <div>
                    <h2 className="font-display text-2xl font-bold">
                      Payment Provider &amp; Regulatory Approval Status
                    </h2>
                    <p className="mt-1 text-neutral-500 dark:text-neutral-400">
                      Live MTN Mobile Money deposits via Markup Pay remain disabled until every
                      Ghana Gaming Commission and payment-provider approval below is verified.
                    </p>
                  </div>
                  <div
                    className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] font-bold ${
                      paymentApproval.liveMtnMomoDepositsAllowed
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                    }`}
                  >
                    {paymentApproval.liveMtnMomoDepositsAllowed
                      ? 'LIVE MTN MOMO APPROVED'
                      : 'LIVE MTN MOMO LOCKED — SANDBOX ONLY'}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {[
                    {
                      label: 'Ghana Gaming Commission License',
                      ok: paymentApproval.ghanaLicenseVerified,
                      statusText: paymentApproval.ghanaLicenseVerified
                        ? `Verified${paymentApproval.ghanaLicenseNumber ? ` (${paymentApproval.ghanaLicenseNumber})` : ''}`
                        : 'Pending Verification',
                    },
                    {
                      label: 'Markup Pay Merchant Approval',
                      ok: paymentApproval.markupPayApproved,
                      statusText: paymentApproval.markupPayApproved
                        ? 'Approved'
                        : 'Pending Approval',
                    },
                    {
                      label: 'MTN Mobile Money Collections',
                      ok: paymentApproval.mtnMomoApproved,
                      statusText: paymentApproval.mtnMomoApproved
                        ? 'Approved'
                        : 'Pending Approval',
                    },
                    {
                      label: 'Markup Pay Server Credentials',
                      ok: paymentApproval.markupPayKeyType === 'LIVE',
                      statusText:
                        paymentApproval.markupPayKeyType === 'LIVE'
                          ? 'LIVE Keys Configured'
                          : paymentApproval.markupPayKeyType === 'SANDBOX'
                            ? 'SANDBOX Test Keys Active'
                            : 'Not Configured',
                    },
                    {
                      label: 'Webhook HMAC-SHA256 Secret',
                      ok: paymentApproval.webhookSecretConfigured,
                      statusText: paymentApproval.webhookSecretConfigured
                        ? 'Configured'
                        : 'Missing',
                    },
                    {
                      label: 'Wallet Credit Confirmation Policy',
                      ok:
                        paymentApproval.webhookOnlyConfirmationEnforced &&
                        !paymentApproval.screenshotCreditingAllowed,
                      statusText: 'Verified Webhook Only · No Screenshots',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800"
                    >
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {item.label}
                      </div>
                      <div
                        className={`mt-1 font-semibold ${
                          item.ok
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {item.statusText}
                      </div>
                    </div>
                  ))}
                </div>

                {paymentApproval.missingRequirements.length > 0 && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50/70 p-3.5 dark:border-red-900/50 dark:bg-red-950/20">
                    <div className="font-semibold text-red-800 dark:text-red-300">
                      Requirements Still Blocking Live MTN Mobile Money Deposits (
                      {paymentApproval.missingRequirements.length})
                    </div>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-red-700 dark:text-red-300">
                      {paymentApproval.missingRequirements.map((req) => (
                        <li key={req}>{req}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Safe Read-Only Markup Pay Signing & Credential Probe */}
                <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50/80 p-3.5 dark:border-neutral-800 dark:bg-neutral-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                        Markup Pay v1 Request Signing Diagnostics (Zero-Charge Probe)
                      </div>
                      <p className="mt-0.5 text-[11px] text-neutral-500">
                        Tests BASE64(SHA256(API_SECRET)) HMAC-SHA256 signing against{' '}
                        <code>https://api-gateway.markuppay.com</code> without charging any wallet.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={probingMarkup}
                      onClick={async () => {
                        setProbingMarkup(true);
                        setError(null);
                        try {
                          const res = await apiFetch<{ result: any }>(
                            '/api/admin/payments/markup-pay/test',
                            { method: 'POST' }
                          );
                          setMarkupProbe(res.result);
                        } catch (err) {
                          setError(
                            err instanceof Error ? err.message : 'Unable to test Markup Pay signing.'
                          );
                        } finally {
                          setProbingMarkup(false);
                        }
                      }}
                      className="h-8 rounded-lg bg-[#111419] px-3 text-[11px] font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
                    >
                      {probingMarkup ? 'Testing Signing...' : 'Test Markup Pay Signing'}
                    </button>
                  </div>
                  {markupProbe && (
                    <div
                      className={`mt-3 rounded-lg border p-3 text-[11px] ${
                        markupProbe.authAccepted
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                          : 'border-red-300 bg-red-50 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200'
                      }`}
                    >
                      <div className="font-bold">
                        {markupProbe.authAccepted
                          ? `Signature Accepted by Markup Pay (HTTP ${markupProbe.httpStatus})`
                          : `Markup Pay Auth Rejected (${markupProbe.errorCode || `HTTP ${markupProbe.httpStatus}`})`}
                      </div>
                      <div className="mt-1 grid grid-cols-1 gap-1 font-mono sm:grid-cols-2">
                        <span>Key Var: {markupProbe.apiKeyEnvVar ?? 'MISSING'} ({markupProbe.keyType}, len={markupProbe.apiKeyLength})</span>
                        <span>Secret Var: {markupProbe.apiSecretEnvVar ?? 'MISSING'} ({markupProbe.secretType}, len={markupProbe.apiSecretLength})</span>
                        <span>Sanitized Wrappers: key={String(markupProbe.apiKeySanitized)}, secret={String(markupProbe.apiSecretSanitized)}</span>
                        <span>Mode Mismatch: {String(markupProbe.keySecretModeMismatch)}</span>
                        {markupProbe.signingDiagnostics && (
                          <>
                            <span>Signing Path: {markupProbe.signingDiagnostics.signingPath}</span>
                            <span>Sig Prefix: {markupProbe.signingDiagnostics.signaturePrefix}</span>
                          </>
                        )}
                      </div>
                      {markupProbe.diagnosticHint && (
                        <p className="mt-2 font-sans font-medium">{markupProbe.diagnosticHint}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 border-t border-neutral-200 pt-4 dark:border-neutral-800 md:grid-cols-2">
                  <div className="space-y-2.5">
                    <div className="font-semibold text-neutral-700 dark:text-neutral-200">
                      Owner Regulatory &amp; Provider Verification Controls
                    </div>
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <span>Gaming Commission of Ghana license verified</span>
                      <input
                        type="checkbox"
                        checked={complianceDraft.ghanaLicenseVerified}
                        onChange={(e) =>
                          updateComplianceField('ghanaLicenseVerified', e.target.checked)
                        }
                        className="h-4 w-4 accent-red-600"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <span>Markup Pay live merchant account approved</span>
                      <input
                        type="checkbox"
                        checked={complianceDraft.markupPayApproved}
                        onChange={(e) =>
                          updateComplianceField('markupPayApproved', e.target.checked)
                        }
                        className="h-4 w-4 accent-red-600"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <span>MTN Mobile Money (MoMo) collections approved</span>
                      <input
                        type="checkbox"
                        checked={complianceDraft.mtnMomoApproved}
                        onChange={(e) =>
                          updateComplianceField('mtnMomoApproved', e.target.checked)
                        }
                        className="h-4 w-4 accent-red-600"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <span>Enable live real-money mode (after all approvals)</span>
                      <input
                        type="checkbox"
                        checked={complianceDraft.realMoneyBettingEnabled}
                        onChange={(e) =>
                          updateComplianceField('realMoneyBettingEnabled', e.target.checked)
                        }
                        className="h-4 w-4 accent-red-600"
                      />
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    <div className="font-semibold text-neutral-700 dark:text-neutral-200">
                      License Reference &amp; Webhook Endpoint
                    </div>
                    <input
                      type="text"
                      value={complianceDraft.ghanaLicenseNumber}
                      onChange={(e) =>
                        updateComplianceField('ghanaLicenseNumber', e.target.value)
                      }
                      placeholder="Ghana Gaming Commission License Number (when issued)"
                      className="h-9 w-full rounded-lg border border-neutral-300 bg-transparent px-3 text-xs dark:border-neutral-700"
                    />
                    <input
                      type="text"
                      value={complianceDraft.paymentApprovalNote}
                      onChange={(e) =>
                        updateComplianceField('paymentApprovalNote', e.target.value)
                      }
                      placeholder="Approval verification notes (auditable in PostgreSQL)"
                      className="h-9 w-full rounded-lg border border-neutral-300 bg-transparent px-3 text-xs dark:border-neutral-700"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-[10px] text-neutral-500">
                        Webhook: {paymentApproval.webhookUrl}
                      </span>
                      <button
                        type="button"
                        disabled={savingCompliance}
                        onClick={() => void saveComplianceGate()}
                        className="rounded-lg bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {savingCompliance
                          ? 'Saving to PostgreSQL...'
                          : complianceDirty
                            ? 'Save Approvals & Activate'
                            : 'Save Compliance Settings'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {gateways.map((g) => (
                <div
                  key={g.code}
                  className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-4 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
                >
                  <div>
                    <div className="flex items-center justify-between font-semibold">
                      <span>{g.name}</span>
                      <span className="font-mono text-[11px] text-neutral-500">
                        {g.mode} · {g.configured ? 'Keys Set' : 'No Keys'}
                      </span>
                    </div>
                    <p className="mt-1 text-neutral-500">{g.notes}</p>
                    <p className="mt-1.5 font-mono text-[10px] text-neutral-400">
                      Env: {g.envKeys.join(', ')}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            apiFetch(`/api/admin/gateways/${g.code}`, {
                              method: 'PUT',
                              body: JSON.stringify({ enabled: !g.enabled }),
                            }),
                          `${g.name} ${g.enabled ? 'disabled' : 'enabled'}.`
                        )
                      }
                      className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium dark:border-neutral-700"
                    >
                      {g.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            apiFetch(`/api/admin/gateways/${g.code}`, {
                              method: 'PUT',
                              body: JSON.stringify({
                                mode: g.mode === 'SANDBOX' ? 'LIVE' : 'SANDBOX',
                              }),
                            }),
                          `${g.name} switched to ${g.mode === 'SANDBOX' ? 'LIVE' : 'SANDBOX'} mode.`
                        )
                      }
                      className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white"
                    >
                      Switch to {g.mode === 'SANDBOX' ? 'LIVE' : 'SANDBOX'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {isOwner && tab === 'APIS' && apiStatus && (
          <div className="space-y-4">
            {/* Highlightly API Monitoring Panel */}
            {apiStatus.highlightly && (() => {
              const hl = apiStatus.highlightly;
              const statusTone =
                hl.status === 'HEALTHY'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : hl.status === 'QUOTA_EXHAUSTED' || hl.status === 'RATE_LIMITED'
                    ? 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300'
                    : hl.status === 'DEGRADED_CACHED'
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-300';
              const statusLabel =
                hl.status === 'HEALTHY'
                  ? 'HEALTHY'
                  : hl.status === 'QUOTA_EXHAUSTED'
                    ? 'QUOTA EXHAUSTED'
                    : hl.status === 'RATE_LIMITED'
                      ? 'RATE LIMITED (HTTP 429)'
                      : hl.status === 'DEGRADED_CACHED'
                        ? 'DEGRADED (SERVING CACHE)'
                        : 'UNCONFIGURED';
              const fmtGmt = (iso: string | null) =>
                iso
                  ? `${new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })} GMT`
                  : 'Never';

              return (
                <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-2xl font-bold">
                        Highlightly API Monitor &amp; Rate-Limit Guard
                      </h2>
                      <p className="mt-0.5 text-neutral-500">
                        Centralized server gateway · {hl.baseUrl} · TTLs: Live{' '}
                        {hl.ttlPolicySeconds?.live ?? 30}s · Fixtures{' '}
                        {hl.ttlPolicySeconds?.fixtures ?? 60}s · Leagues/Teams{' '}
                        {Math.round((hl.ttlPolicySeconds?.leaguesAndTeams ?? 64800) / 3600)}h ·
                        Completed {Math.round((hl.ttlPolicySeconds?.completedMatch ?? 21600) / 3600)}h
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold ${statusTone}`}>
                        {statusLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => void refresh(false)}
                        className="h-8 rounded-lg border border-neutral-300 px-3 text-[11px] font-semibold hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        Refresh Metrics
                      </button>
                    </div>
                  </div>

                  {/* Quota Exhausted Alert Banner */}
                  {hl.quotaExhausted && (
                    <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3.5 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                      <div className="font-bold">
                        Highlightly Daily API Quota Exhausted — Outbound Retries Paused
                      </div>
                      <p className="mt-1">
                        Quota exhausted at <strong>{fmtGmt(hl.quotaExhaustedAt)}</strong>.
                        {hl.rateLimitResetAt
                          ? ` Automatic requests will resume after ${fmtGmt(hl.rateLimitResetAt)}.`
                          : ' Requests remain paused until the provider quota window resets.'}{' '}
                        Cached fixtures continue serving users with last-updated timestamps.
                      </p>
                    </div>
                  )}

                  {/* Active 429 Exponential Backoff Banner */}
                  {!hl.quotaExhausted && hl.backoffUntil && (
                    <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                      <div className="font-bold">
                        HTTP 429 Exponential Backoff Active ({hl.consecutive429s} consecutive 429)
                      </div>
                      <p className="mt-1">
                        Next outbound Highlightly request allowed after{' '}
                        <strong>{fmtGmt(hl.backoffUntil)}</strong>. Serving cached data in the
                        meantime without retrying.
                      </p>
                    </div>
                  )}

                  {/* Core Metrics Grid */}
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Total API Requests</div>
                      <div className="mt-1 font-mono text-lg font-bold">{hl.totalRequests}</div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Successful</div>
                      <div className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
                        {hl.successfulRequests}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Failed</div>
                      <div className="mt-1 font-mono text-lg font-bold text-red-700 dark:text-red-400">
                        {hl.failedRequests}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">HTTP 429 Errors</div>
                      <div className="mt-1 font-mono text-lg font-bold text-red-600 dark:text-red-400">
                        {hl.http429Errors}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Remaining Quota</div>
                      <div className="mt-1 font-mono text-base font-bold">
                        {hl.rateLimitRemaining !== null
                          ? `${hl.rateLimitRemaining}${hl.rateLimitLimit !== null ? ` / ${hl.rateLimitLimit}` : ''}`
                          : 'Awaiting Header'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Cache Hit Rate</div>
                      <div className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
                        {hl.cacheHitRate}%
                      </div>
                    </div>
                  </div>

                  {/* Secondary Operational Details */}
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Last Successful Request</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold">
                        {fmtGmt(hl.lastSuccessfulRequestAt)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Last Failed Request</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold">
                        {fmtGmt(hl.lastFailedRequestAt)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Cache Breakdown</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold">
                        Hits: {hl.cacheHits} · Deduped: {hl.dedupedRequests} · Misses: {hl.cacheMisses}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Active / Cached Entries</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold">
                        In-flight: {hl.activeInFlight} · Cached: {hl.cachedEntriesCount} · Live:{' '}
                        {apiStatus.highlightlyLiveCount ?? 0}
                      </div>
                    </div>
                  </div>

                  {hl.lastError && (
                    <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-950/30 dark:text-red-300">
                      <strong>Last Highlightly Error:</strong> {hl.lastError}
                    </p>
                  )}
                </div>
              );
            })()}

            {apiStatus.quota && (
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-2xl font-bold">
                      API-Football Quota &amp; Cache Monitor
                    </h2>
                    <p className="mt-0.5 text-neutral-500">
                      Endpoint: {apiStatus.quota.baseUrl} · Timezone: {apiStatus.quota.timezone} ·
                      Independent Poisson Odds Engine Active
                    </p>
                  </div>
                  <span
                    className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold ${
                      apiStatus.quota.configured
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    {apiStatus.quota.configured ? 'API_FOOTBALL_KEY SET' : 'KEY NOT CONFIGURED'}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                    <div className="text-[11px] text-neutral-500">Daily Remaining</div>
                    <div className="mt-1 font-mono text-base font-bold">
                      {apiStatus.quota.requestsRemaining !== null
                        ? `${apiStatus.quota.requestsRemaining}${apiStatus.quota.requestsLimit ? ` / ${apiStatus.quota.requestsLimit}` : ''}`
                        : 'Awaiting Sync'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                    <div className="text-[11px] text-neutral-500">Per-Min Remaining</div>
                    <div className="mt-1 font-mono text-base font-bold">
                      {apiStatus.quota.perMinuteRemaining !== null
                        ? `${apiStatus.quota.perMinuteRemaining}${apiStatus.quota.perMinuteLimit ? ` / ${apiStatus.quota.perMinuteLimit}` : ''}`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                    <div className="text-[11px] text-neutral-500">Cache Hits / Misses</div>
                    <div className="mt-1 font-mono text-base font-bold">
                      {apiStatus.quota.cacheHits} / {apiStatus.quota.cacheMisses}
                    </div>
                  </div>
                  <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                    <div className="text-[11px] text-neutral-500">Live Matches Now</div>
                    <div className="mt-1 font-mono text-base font-bold">
                      {apiStatus.liveProviderCount ?? 0}
                    </div>
                  </div>
                </div>
                {apiStatus.quota.lastError && (
                  <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-950/30 dark:text-red-300">
                    {apiStatus.quota.lastError}
                  </p>
                )}
              </div>
            )}

            {/* GameData365 E-Games API Connection & Usage Monitor */}
            {apiStatus.gamedata365 && (() => {
              const gd = apiStatus.gamedata365 as GameData365MonitorStatus;
              const statusTone =
                gd.status === 'CONNECTED'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : gd.status === 'DEGRADED'
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                    : gd.status === 'RATE_LIMITED' || gd.status === 'DISCONNECTED'
                      ? 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300'
                      : 'bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-300';
              const statusLabel =
                gd.status === 'CONNECTED'
                  ? 'CONNECTED'
                  : gd.status === 'DEGRADED'
                    ? 'DEGRADED (PARTIAL)'
                    : gd.status === 'RATE_LIMITED'
                      ? 'RATE LIMITED (HTTP 429)'
                      : gd.status === 'DISCONNECTED'
                        ? 'DISCONNECTED'
                        : 'UNCONFIGURED';
              const fmtGmt = (iso: string | null) =>
                iso
                  ? `${new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })} GMT`
                  : 'Never';
              const planEntries = gd.planInfo
                ? Object.entries(gd.planInfo).filter(([, v]) => v !== null && v !== undefined && v !== '')
                : [];

              return (
                <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-2xl font-bold">
                        GameData365 E-Games API Connection Status
                      </h2>
                      <p className="mt-0.5 text-neutral-500">
                        Base URL: <span className="font-mono">{gd.baseUrl}</span> · Auth Header:{' '}
                        <span className="font-mono">{gd.authHeader}</span> · Env:{' '}
                        <span className="font-mono">{gd.envVarName}</span> (
                        {gd.configured ? 'Configured' : 'Not set'}) · Cache TTLs: Live{' '}
                        {gd.ttlPolicySeconds.live}s · History {gd.ttlPolicySeconds.history}s · Records{' '}
                        {gd.ttlPolicySeconds.records}s
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold ${statusTone}`}>
                        {statusLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => void refresh(false)}
                        className="h-8 rounded-lg border border-neutral-300 px-3 text-[11px] font-semibold hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        Refresh Metrics
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            const res = await apiFetch<{
                              ok: boolean;
                              message: string;
                              monitor: GameData365MonitorStatus;
                            }>('/api/admin/gamedata365/sync', { method: 'POST' });
                            setApiStatus((prev: any) =>
                              prev ? { ...prev, gamedata365: res.monitor } : prev
                            );
                            setNotice(res.message);
                          }, 'GameData365 synchronization test completed.')
                        }
                        className="h-8 rounded-lg bg-[#E41827] px-3.5 text-[11px] font-bold text-white hover:bg-[#c81320]"
                      >
                        Test Live Sync
                      </button>
                    </div>
                  </div>

                  {!gd.configured && (
                    <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                      <div className="font-bold">GAMEDATA365_API_KEY Not Configured</div>
                      <p className="mt-1">
                        Add <code className="font-mono font-semibold">GAMEDATA365_API_KEY</code> in
                        server environment variables (Settings → Secrets or Vercel Environment
                        Variables) to activate live E-Games synchronization from{' '}
                        <span className="font-mono">{gd.baseUrl}</span>.
                      </p>
                    </div>
                  )}

                  {gd.backoffUntil && (
                    <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3.5 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                      <div className="font-bold">Rate-Limit Backoff Active (HTTP 429)</div>
                      <p className="mt-1">
                        Outbound requests paused until <strong>{fmtGmt(gd.backoffUntil)}</strong>.
                        Previously cached snapshots continue serving marked as stale.
                      </p>
                    </div>
                  )}

                  {/* Usage & Request Metrics Grid */}
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Total Requests</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {gd.totalRequests}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Successful</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {gd.successfulRequests}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Failed</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-red-700 dark:text-red-400">
                        {gd.failedRequests}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">HTTP 429 Limits</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-red-600 dark:text-red-400">
                        {gd.http429Errors}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">API Usage / Remaining</div>
                      <div className="mt-1 font-mono text-base font-bold tabular-nums">
                        {gd.rateLimitRemaining !== null
                          ? `${gd.rateLimitRemaining}${gd.rateLimitLimit !== null ? ` / ${gd.rateLimitLimit}` : ''}`
                          : 'Awaiting Header'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Cache Hit Rate</div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {gd.cacheHitRate}%
                      </div>
                    </div>
                  </div>

                  {/* Synchronization Timestamps & Cache Details */}
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Last Successful Sync</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold tabular-nums">
                        {fmtGmt(gd.lastSuccessfulSyncAt)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Last Failed Request</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold tabular-nums">
                        {fmtGmt(gd.lastFailedAt)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Rate Limit Reset</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold tabular-nums">
                        {gd.rateLimitResetAt ? fmtGmt(gd.rateLimitResetAt) : 'Not reported'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] text-neutral-500">Cache / Deduplication</div>
                      <div className="mt-1 font-mono text-[11px] font-semibold tabular-nums">
                        Hits: {gd.cacheHits} · Deduped: {gd.dedupedRequests} · Cached: {gd.cachedEntriesCount}
                      </div>
                    </div>
                  </div>

                  {planEntries.length > 0 && (
                    <div className="mt-3 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] font-semibold text-neutral-500">
                        Subscription / Plan Metadata Reported by GameData365
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
                        {planEntries.map(([k, v]) => (
                          <span key={k}>
                            <span className="text-neutral-500">{k}:</span>{' '}
                            <span className="font-semibold text-neutral-900 dark:text-white">
                              {String(v)}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Vertical Endpoints Breakdown */}
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                          <th className="py-2 pr-3 font-semibold">Vertical</th>
                          <th className="py-2 px-3 font-semibold">Endpoint</th>
                          <th className="py-2 px-3 font-semibold">Status</th>
                          <th className="py-2 px-3 text-right font-semibold">HTTP</th>
                          <th className="py-2 px-3 text-right font-semibold">Live Feeds</th>
                          <th className="py-2 pl-3 text-right font-semibold">Last Synced</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {gd.verticals.map((v) => {
                          const vColor =
                            v.status === 'CONNECTED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : v.status === 'UNSUBSCRIBED'
                                ? 'text-amber-700 dark:text-amber-400'
                                : v.status === 'ERROR' || v.status === 'RATE_LIMITED'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-neutral-500';
                          return (
                            <tr key={v.vertical}>
                              <td className="py-2 pr-3 font-semibold text-neutral-900 dark:text-white">
                                {v.label}
                              </td>
                              <td className="py-2 px-3 font-mono text-neutral-600 dark:text-neutral-400">
                                {v.endpoint}
                              </td>
                              <td className={`py-2 px-3 font-mono font-bold ${vColor}`}>
                                {v.status}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                                {v.httpStatus ?? '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">
                                {v.gamesCount}
                              </td>
                              <td className="py-2 pl-3 text-right font-mono tabular-nums text-neutral-500">
                                {fmtGmt(v.lastSyncedAt)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {gd.lastError && (
                    <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-950/30 dark:text-red-300">
                      <strong>Last GameData365 Error:</strong> {gd.lastError}
                    </p>
                  )}

                  {gd.recentErrors.length > 0 && (
                    <div className="mt-3 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
                      <div className="text-[11px] font-semibold text-neutral-500">
                        Recent API Request Errors ({gd.recentErrors.length})
                      </div>
                      <ul className="mt-2 space-y-1.5 font-mono text-[11px]">
                        {gd.recentErrors.slice(0, 6).map((errItem, idx) => (
                          <li
                            key={`${errItem.at}-${idx}`}
                            className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-100 pb-1 last:border-b-0 last:pb-0 dark:border-neutral-800/80"
                          >
                            <span className="text-red-700 dark:text-red-300">
                              [{errItem.status ?? 'NET'}] {errItem.endpoint} — {errItem.message}
                            </span>
                            <span className="text-neutral-500 tabular-nums">
                              {fmtGmt(errItem.at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {apiStatus.providers.map((p: any) => {
                const isActive = apiStatus.activeProvider === p.code;
                return (
                  <div
                    key={p.code}
                    className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-2xl font-bold">{p.name}</h2>
                      <span className="font-mono text-[11px] font-semibold">
                        {isActive ? 'ACTIVE' : 'STANDBY'}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-neutral-500">
                      Env key: {p.envKeyName} ({p.configured ? 'Configured' : 'Not set'})
                    </p>
                    <ul className="mt-3 list-disc space-y-1 pl-4 text-neutral-600 dark:text-neutral-400">
                      {p.capabilities.map((c: string) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                    <div className="mt-4 flex gap-2">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () =>
                                apiFetch('/api/admin/api-providers', {
                                  method: 'PUT',
                                  body: JSON.stringify({ activeProvider: p.code }),
                                }),
                              `Active provider switched to ${p.name}.`
                            )
                          }
                          className="h-9 rounded-lg border border-neutral-300 px-3 font-semibold dark:border-neutral-700"
                        >
                          Set Active
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            const res = await apiFetch<{ message: string }>(
                              '/api/admin/api-providers/sync',
                              {
                                method: 'POST',
                                body: JSON.stringify({ provider: p.code }),
                              }
                            );
                            setNotice(res.message);
                          }, `Sync check completed for ${p.name}.`)
                        }
                        className="h-9 rounded-lg bg-red-600 px-4 font-semibold text-white"
                      >
                        Test Live Sync
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isOwner && tab === 'SYSTEM' && systemStatus && (
          <div className="space-y-4">
            {/* Fixtures & Integrations KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Total Fixtures', systemStatus.fixtures.total],
                ['Live / HT Matches', systemStatus.fixtures.live],
                ['Upcoming Matches', systemStatus.fixtures.upcoming],
                ['External API Fixtures', systemStatus.fixtures.externalApi],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
                >
                  <div className="text-[11px] font-medium text-neutral-500">{label}</div>
                  <div className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                    {val}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Casino Categories Manager */}
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-2xl font-bold">Casino Categories</h2>
                  <span className="font-mono text-[11px] text-neutral-500">
                    {systemStatus.casino.configured ? 'Connected' : 'Unconfigured'}
                  </span>
                </div>
                <p className="mt-1 text-neutral-500">
                  Toggle which categories appear in the ADD GAMES casino lobby.
                </p>
                <div className="mt-4 space-y-2">
                  {systemStatus.casino.categories.map((cat: any) => (
                    <label
                      key={cat.key}
                      className="flex items-center justify-between rounded-xl border border-neutral-200 px-3 py-2.5 dark:border-neutral-800"
                    >
                      <span className="font-semibold">{cat.label}</span>
                      <input
                        type="checkbox"
                        checked={cat.enabled}
                        onChange={(e) =>
                          void runAction(
                            () =>
                              apiFetch('/api/admin/casino-categories', {
                                method: 'PUT',
                                body: JSON.stringify({
                                  categories: [{ key: cat.key, enabled: e.target.checked }],
                                }),
                              }),
                            `${cat.label} ${e.target.checked ? 'enabled' : 'hidden'}.`
                          )
                        }
                        className="h-4 w-4 accent-[#CA9A04]"
                      />
                    </label>
                  ))}
                </div>
                {!systemStatus.casino.configured && (
                  <div className="mt-4 rounded-xl bg-neutral-50 p-3 text-[11px] text-neutral-600 dark:bg-[#0A0A0C] dark:text-neutral-400">
                    Missing env keys:{' '}
                    <span className="font-mono font-semibold">
                      {systemStatus.casino.missingEnvKeys.join(', ')}
                    </span>
                  </div>
                )}
              </div>

              {/* System & API Errors */}
              <div className="rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                <h2 className="font-display text-2xl font-bold">API Health &amp; Errors</h2>
                <div className="mt-3 space-y-2 text-[11px]">
                  <div className="flex justify-between rounded-lg bg-neutral-50 px-3 py-2 dark:bg-[#0A0A0C]">
                    <span className="text-neutral-500">Markup Pay Gateway (API v1)</span>
                    <span
                      className={`font-mono font-semibold ${
                        systemStatus.payments.markupPayConfigured
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {systemStatus.payments.markupPayConfigured
                        ? `Configured (${systemStatus.payments.markupPay?.keyType ?? 'OK'})`
                        : 'Missing Secrets'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-neutral-50 px-3 py-2 text-[11px] dark:bg-[#0A0A0C]">
                    <span className="text-neutral-500">Init Endpoint: </span>
                    <span className="break-all font-mono font-semibold">
                      {(systemStatus.payments.markupPay?.baseUrl ?? 'https://api-gateway.markuppay.com') +
                        (systemStatus.payments.markupPay?.initEndpoint ?? '/v1/payments/initiate')}
                    </span>
                  </div>
                  {systemStatus.payments.markupPay?.missingEnvKeys?.length > 0 && (
                    <div className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                      <span className="font-semibold">Missing keys: </span>
                      <span className="font-mono">
                        {systemStatus.payments.markupPay.missingEnvKeys.join(', ')}
                      </span>
                    </div>
                  )}
                  <div className="rounded-lg bg-neutral-50 px-3 py-2 text-[11px] dark:bg-[#0A0A0C]">
                    <span className="text-neutral-500">Production Webhook URL: </span>
                    <span className="break-all font-mono font-semibold">
                      {systemStatus.payments.webhookUrl ?? 'https://www.strikebet.online/api/webhooks/markuppay'}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-neutral-50 px-3 py-2 dark:bg-[#0A0A0C]">
                    <span className="text-neutral-500">Configured Payment Gateways</span>
                    <span className="font-mono font-semibold">
                      {systemStatus.payments.configuredProviders} / {systemStatus.payments.totalProviders}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-neutral-50 px-3 py-2 dark:bg-[#0A0A0C]">
                    <span className="text-neutral-500">Failed / Rejected Webhooks</span>
                    <span className="font-mono font-semibold">
                      {systemStatus.payments.failedWebhooksCount}
                    </span>
                  </div>
                </div>

                <div className="mt-4 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                  <div className="mb-2 font-semibold text-neutral-700 dark:text-neutral-300">
                    Recent Errors
                  </div>
                  {systemStatus.recentErrors.length === 0 ? (
                    <p className="text-neutral-500">No recent API or webhook errors recorded.</p>
                  ) : (
                    <div className="space-y-2">
                      {systemStatus.recentErrors.map((err: any, i: number) => (
                        <div
                          key={i}
                          className="rounded-lg border border-red-200 bg-red-50/70 p-2.5 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
                        >
                          <div className="flex justify-between font-semibold">
                            <span>{err.source}</span>
                            <span className="font-mono text-[10px]">
                              {new Date(err.at).toLocaleTimeString('en-GB', {
                                timeZone: 'Africa/Accra',
                              })}{' '}
                              GMT
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px]">{err.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {isOwner && tab === 'WEBHOOKS' && (
          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-3 py-3">Provider</th>
                    <th className="px-3 py-3">Ref</th>
                    <th className="px-3 py-3">Signature</th>
                    <th className="px-4 py-3">Status / Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {webhooks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
                        No webhook events received yet.
                      </td>
                    </tr>
                  ) : (
                    webhooks.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-2.5 font-mono">
                          {new Date(ev.createdAt).toLocaleTimeString()}
                        </td>
                        <td className="px-3 py-2.5">{ev.providerCode}</td>
                        <td className="px-3 py-2.5 font-mono">{ev.reference ?? '—'}</td>
                        <td className="px-3 py-2.5 font-semibold">
                          {ev.signatureValid ? 'Valid' : 'Invalid'}
                        </td>
                        <td className="px-4 py-2.5 text-neutral-500">
                          {ev.processingStatus} · {ev.note}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {isOwner && tab === 'PROMOS' && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <form
              onSubmit={createPromo}
              className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
            >
              <h2 className="text-sm font-bold">Publish Promotion</h2>
              <input
                required
                placeholder="Title"
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
                className="h-10 w-full rounded-lg border border-neutral-300 px-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
              <input
                required
                placeholder="Promo Code (e.g. WEEKEND50)"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                className="h-10 w-full rounded-lg border border-neutral-300 px-3 font-mono dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
              <textarea
                rows={3}
                placeholder="Terms & details"
                value={promoDesc}
                onChange={(e) => setPromoDesc(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 p-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
              <button
                type="submit"
                className="h-10 rounded-lg bg-red-600 px-4 font-semibold text-white"
              >
                Create Promotion
              </button>
            </form>

            <form
              onSubmit={sendBroadcast}
              className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
            >
              <h2 className="text-sm font-bold">Broadcast Notification</h2>
              <input
                required
                placeholder="Announcement title"
                value={bcTitle}
                onChange={(e) => setBcTitle(e.target.value)}
                className="h-10 w-full rounded-lg border border-neutral-300 px-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
              <textarea
                required
                rows={3}
                placeholder="Announcement message for all users"
                value={bcMessage}
                onChange={(e) => setBcMessage(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 p-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
              />
              <button
                type="submit"
                className="h-10 rounded-lg bg-red-600 px-4 font-semibold text-white"
              >
                Send Broadcast
              </button>
            </form>
          </div>
        )}

        {tab === 'SUPPORT' && (
          <div className="space-y-3">
            {tickets.length === 0 ? (
              <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-xs text-neutral-500 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                No customer support tickets yet.
              </div>
            ) : (
              tickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded-2xl border border-neutral-200 bg-white p-4 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]"
                >
                  <div className="flex justify-between font-semibold">
                    <span>
                      {t.subject} · {t.userEmail}
                    </span>
                    <span>{t.status}</span>
                  </div>
                  <p className="mt-1 text-neutral-600 dark:text-neutral-400">{t.message}</p>
                  {t.status !== 'RESOLVED' && (
                    <div className="mt-3 flex gap-2">
                      <input
                        value={replyMap[t.id] ?? ''}
                        onChange={(e) =>
                          setReplyMap((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                        placeholder="Write response..."
                        className="h-9 flex-1 rounded-lg border border-neutral-300 px-3 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () =>
                              apiFetch(`/api/admin/support/${t.id}/reply`, {
                                method: 'POST',
                                body: JSON.stringify({ reply: replyMap[t.id] ?? '' }),
                              }),
                            'Support reply sent.'
                          )
                        }
                        className="h-9 rounded-lg bg-red-600 px-4 font-semibold text-white"
                      >
                        Reply &amp; Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {isOwner && tab === 'SETTINGS' && overview && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <h2 className="font-display text-2xl font-bold">Commission Split</h2>
              <p className="leading-relaxed text-neutral-600 dark:text-neutral-400">
                Configure your platform management fee vs sub-admin commission (e.g. 30/70 or 20/80).
              </p>
              <div className="flex items-end gap-3">
                <div className="flex-1">
                  <label className="mb-1 block font-medium text-neutral-500">
                    Platform share (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={splitInput}
                    onChange={(e) => setSplitInput(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 font-mono font-semibold dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <div className="pb-2.5 font-mono text-xs text-neutral-500">
                  Sub-admin: {Math.max(0, 100 - (Number(splitInput) || 0))}%
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void runAction(
                      () =>
                        apiFetch('/api/admin/settings', {
                          method: 'PUT',
                          body: JSON.stringify({ platformSharePercent: Number(splitInput) }),
                        }),
                      'Commission split updated across dashboard and sub-admins.'
                    )
                  }
                  className="h-10 rounded-lg bg-[#CA9A04] px-4 font-bold text-white hover:bg-[#b58903]"
                >
                  Save Split
                </button>
              </div>
              <div className="border-t border-neutral-200 pt-3 text-[11px] text-neutral-500 dark:border-neutral-800">
                Locked Website Owner: <strong className="font-mono">{overview.settings.ownerEmail ?? 'nextwinservice@gmail.com'}</strong>
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 text-xs shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-2xl font-bold">Ghana Compliance Gate</h2>
                <span
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold ${
                    paymentApproval?.liveMtnMomoDepositsAllowed
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {paymentApproval?.liveMtnMomoDepositsAllowed
                    ? 'LIVE DEPOSITS & REAL MONEY ACTIVE'
                    : 'SANDBOX / LOCKED UNTIL SAVED'}
                </span>
              </div>
              <p className="leading-relaxed text-neutral-600 dark:text-neutral-400">
                {overview.settings.complianceNotice}
              </p>
              <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>Gaming Commission of Ghana license verified</span>
                  <input
                    type="checkbox"
                    checked={complianceDraft.ghanaLicenseVerified}
                    onChange={(e) =>
                      updateComplianceField('ghanaLicenseVerified', e.target.checked)
                    }
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>Markup Pay merchant approval verified</span>
                  <input
                    type="checkbox"
                    checked={complianceDraft.markupPayApproved}
                    onChange={(e) => updateComplianceField('markupPayApproved', e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>MTN Mobile Money collections approval verified</span>
                  <input
                    type="checkbox"
                    checked={complianceDraft.mtnMomoApproved}
                    onChange={(e) => updateComplianceField('mtnMomoApproved', e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>Disable sandbox testing mode (use live real money)</span>
                  <input
                    type="checkbox"
                    checked={complianceDraft.sandboxTestingDisabled}
                    onChange={(e) => toggleDisableSandboxMaster(e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>Enable real-money betting</span>
                  <input
                    type="checkbox"
                    checked={complianceDraft.realMoneyBettingEnabled}
                    onChange={(e) =>
                      updateComplianceField('realMoneyBettingEnabled', e.target.checked)
                    }
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-4">
                  <span>Require KYC before live withdrawals</span>
                  <input
                    type="checkbox"
                    checked={complianceDraft.requireKycForWithdrawals}
                    onChange={(e) =>
                      updateComplianceField('requireKycForWithdrawals', e.target.checked)
                    }
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
                <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={complianceDraft.ghanaLicenseNumber}
                    onChange={(e) =>
                      updateComplianceField('ghanaLicenseNumber', e.target.value)
                    }
                    placeholder="Gaming Commission License Number (optional)"
                    className="h-9 rounded-lg border border-neutral-300 bg-transparent px-3 text-xs dark:border-neutral-700"
                  />
                  <input
                    type="text"
                    value={complianceDraft.paymentApprovalNote}
                    onChange={(e) =>
                      updateComplianceField('paymentApprovalNote', e.target.value)
                    }
                    placeholder="Compliance approval note (optional)"
                    className="h-9 rounded-lg border border-neutral-300 bg-transparent px-3 text-xs dark:border-neutral-700"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                  <span className="text-[11px] text-neutral-500">
                    {complianceDirty
                      ? 'You have unsaved Ghana Compliance Gate changes.'
                      : overview.settings.paymentApprovalUpdatedAt
                        ? `Last saved: ${new Date(overview.settings.paymentApprovalUpdatedAt).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })} GMT`
                        : 'Tick the required compliance checkboxes, then click Save.'}
                  </span>
                  <button
                    type="button"
                    disabled={savingCompliance}
                    onClick={() => void saveComplianceGate()}
                    className="h-10 rounded-lg bg-red-600 px-5 font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
                  >
                    {savingCompliance
                      ? 'Saving...'
                      : complianceDirty
                        ? 'Save Ghana Compliance Gate'
                        : 'Save Settings'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {isOwner && tab === 'AUDIT' && (
          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-3 py-3">Actor</th>
                    <th className="px-3 py-3">Action</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="px-4 py-2.5 font-mono">
                        {new Date(log.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5">{log.actorEmail}</td>
                      <td className="px-3 py-2.5 font-semibold">{log.action}</td>
                      <td className="px-4 py-2.5 text-neutral-500">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Circular Menu Admin Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex w-72 flex-col bg-white p-5 shadow-2xl dark:bg-[#0E0E12]">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <StrikeCrest />
                <div className="leading-tight">
                  <div className="font-display text-lg font-extrabold">
                    STRIKE<span className="text-[#CA9A04]">BET</span>
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {isOwner ? 'Owner Menu' : 'Sub-Admin Menu'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close admin menu"
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-1 overflow-y-auto text-sm">
              {tabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    setDrawerOpen(false);
                  }}
                  className={`block w-full rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                    tab === id
                      ? 'bg-[#0F172A] text-white dark:bg-[#CA9A04] dark:text-neutral-950'
                      : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {onExitToSportsbook && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onExitToSportsbook();
                }}
                className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-neutral-300 text-xs font-semibold text-neutral-800 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Sportsbook
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Close drawer backdrop"
            onClick={() => setDrawerOpen(false)}
            className="flex-1 bg-black/55 backdrop-blur-[1px]"
          />
        </div>
      )}

      {/* Promote / Edit Sub-Admin Permissions Modal */}
      {promoteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold">
                {promoteTarget.role === 'SUB_ADMIN'
                  ? 'Update Sub-Admin Permissions'
                  : 'Make User Sub-Admin'}
              </h3>
              <button
                type="button"
                onClick={() => setPromoteTarget(null)}
                className="rounded-lg p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              {promoteTarget.fullName} ({promoteTarget.email}) will access only the admin
              dashboard tools enabled below, scoped to their assigned customer network.
            </p>
            <div className="mt-4 space-y-2 text-xs">
              {ALL_SUB_ADMIN_PERMISSIONS.map(([key, label]) => {
                const checked = promotePerms.includes(key);
                return (
                  <label
                    key={key}
                    className="flex items-center justify-between rounded-xl border border-neutral-200 px-3 py-2.5 dark:border-neutral-800"
                  >
                    <span className="font-medium">{label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setPromotePerms((prev) =>
                          e.target.checked ? [...prev, key] : prev.filter((p) => p !== key)
                        )
                      }
                      className="h-4 w-4 accent-[#CA9A04]"
                    />
                  </label>
                );
              })}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromoteTarget(null)}
                className="h-9 rounded-lg border border-neutral-300 px-4 text-xs font-semibold dark:border-neutral-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmPromoteUser()}
                className="h-9 rounded-lg bg-[#0F172A] px-4 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Confirm Sub-Admin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
