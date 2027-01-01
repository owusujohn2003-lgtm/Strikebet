import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  History,
  Lock,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  User as UserIcon,
  Users,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import type {
  AssignedGroupWithdrawalRestriction,
  UserRole,
  Wallet,
  WithdrawalRecord,
  WithdrawalRestrictionCustomerSummary,
  WithdrawalRestrictionHistoryRecord,
  WithdrawalRestrictionType,
} from '../types';

interface AssignedGroupSummary {
  scopeKey: string;
  scopeLabel: string;
  assignedUsersCount: number;
  policy: AssignedGroupWithdrawalRestriction | null;
}

interface WithdrawalRestrictionsTabProps {
  currentUserRole: UserRole;
  currentUserEmail?: string;
  autoOpenAssignedGroupModal?: boolean;
  onAssignedGroupModalOpened?: () => void;
  onAssignedGroupChanged?: (policy: AssignedGroupWithdrawalRestriction | null) => void;
}

interface CustomersListResponse {
  customers: WithdrawalRestrictionCustomerSummary[];
  assignedGroup?: AssignedGroupSummary;
  summary: {
    totalManagedCustomers: number;
    restrictedCount: number;
    activeCount: number;
    scope: 'PLATFORM_ALL' | 'SUB_ADMIN_ASSIGNED';
  };
}

interface CustomerDetailResponse {
  customer: WithdrawalRestrictionCustomerSummary;
  wallet: Wallet;
  withdrawals: WithdrawalRecord[];
  pendingWithdrawals: WithdrawalRecord[];
  history: WithdrawalRestrictionHistoryRecord[];
}

interface HistoryResponse {
  history: WithdrawalRestrictionHistoryRecord[];
  scope: 'PLATFORM_ALL' | 'SUB_ADMIN_ASSIGNED';
}

const PRESET_RESTRICTION_REASONS = [
  'Account Activity & Website Protocol Review',
  'Identity & KYC Documentation Verification Required',
  'Payment Method Ownership Verification',
  'Unusual Betting or Bonus Protocol Review',
  'Duplicate / Linked Account Investigation',
  'Compliance & Security Team Manual Review',
];

const DEFAULT_DISCLAIMER_TEMPLATE =
  'Your withdrawal functionality has temporarily been restricted due to a review of your account activity. Please contact our support team and follow the instructions provided to resolve this matter. Your withdrawal access will be reviewed once the necessary verification process has been completed.';

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GH', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function restrictionTypeLabel(type: WithdrawalRestrictionType): string {
  return type === 'TEMPORARY' ? 'Temporary Restriction' : 'Requires Manual Review';
}

export function WithdrawalRestrictionsTab({
  currentUserRole,
  autoOpenAssignedGroupModal = false,
  onAssignedGroupModalOpened,
  onAssignedGroupChanged,
}: WithdrawalRestrictionsTabProps) {
  const isMainAdmin = currentUserRole === 'ADMIN';

  const [subView, setSubView] = useState<'CONTROLS' | 'HISTORY'>('CONTROLS');
  const [emailQuery, setEmailQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'RESTRICTED' | 'ACTIVE'>('ALL');

  const [customers, setCustomers] = useState<WithdrawalRestrictionCustomerSummary[]>([]);
  const [assignedGroup, setAssignedGroup] = useState<AssignedGroupSummary>({
    scopeKey: isMainAdmin ? 'MAIN_ADMIN_DIRECT' : '',
    scopeLabel: isMainAdmin
      ? 'Direct Main Admin Users Only (Excludes Sub-Admin Networks)'
      : 'Users Assigned to Your Sub-Admin Account Only',
    assignedUsersCount: 0,
    policy: null,
  });
  const [summary, setSummary] = useState<CustomersListResponse['summary']>({
    totalManagedCustomers: 0,
    restrictedCount: 0,
    activeCount: 0,
    scope: isMainAdmin ? 'PLATFORM_ALL' : 'SUB_ADMIN_ASSIGNED',
  });
  const [loadingList, setLoadingList] = useState(true);

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [historyRows, setHistoryRows] = useState<WithdrawalRestrictionHistoryRecord[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyActionFilter, setHistoryActionFilter] = useState<
    'ALL' | 'RESTRICTED' | 'DISCLAIMER_UPDATED' | 'RESTORED'
  >('ALL');
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Individual Restrict / Edit Disclaimer Modal State
  const [modalMode, setModalMode] = useState<'RESTRICT' | 'EDIT' | null>(null);
  const [selectedReasonPreset, setSelectedReasonPreset] = useState<string>(
    PRESET_RESTRICTION_REASONS[0]
  );
  const [customReason, setCustomReason] = useState('');
  const [restrictionType, setRestrictionType] =
    useState<WithdrawalRestrictionType>('MANUAL_REVIEW');
  const [disclaimerDraft, setDisclaimerDraft] = useState(DEFAULT_DISCLAIMER_TEMPLATE);
  const [previewMode, setPreviewMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Individual Restore Confirmation Modal State
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');

  // Assigned Users Group Restriction & Message Publisher Modal State
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupRestoreModalOpen, setGroupRestoreModalOpen] = useState(false);
  const [groupReason, setGroupReason] = useState('Assigned Account Withdrawal Review');
  const [groupRestrictionType, setGroupRestrictionType] =
    useState<WithdrawalRestrictionType>('TEMPORARY');
  const [groupMessage, setGroupMessage] = useState(DEFAULT_DISCLAIMER_TEMPLATE);
  const [groupPreviewMode, setGroupPreviewMode] = useState(false);
  const [groupResolutionNote, setGroupResolutionNote] = useState('');
  const [groupSubmitting, setGroupSubmitting] = useState(false);

  const loadCustomers = useCallback(
    async (opts?: { q?: string; status?: 'ALL' | 'RESTRICTED' | 'ACTIVE' }) => {
      setLoadingList(true);
      setError(null);
      try {
        const q = (opts?.q ?? emailQuery).trim();
        const st = opts?.status ?? statusFilter;
        const params = new URLSearchParams();
        if (q) params.set('email', q);
        if (st !== 'ALL') params.set('status', st);
        const queryStr = params.toString();
        const res = await apiFetch<CustomersListResponse>(
          `/api/admin/withdrawal-restrictions/customers${queryStr ? `?${queryStr}` : ''}`
        );
        setCustomers(res.customers);
        setSummary(res.summary);
        if (res.assignedGroup) {
          setAssignedGroup(res.assignedGroup);
          onAssignedGroupChanged?.(res.assignedGroup.policy ?? null);
        }
        setSelectedUserId((prev) => {
          if (prev && res.customers.some((c) => c.id === prev)) return prev;
          return res.customers[0]?.id ?? null;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load customer accounts.');
      } finally {
        setLoadingList(false);
      }
    },
    [emailQuery, statusFilter, onAssignedGroupChanged]
  );

  const loadCustomerDetail = useCallback(async (userId: string) => {
    setLoadingDetail(true);
    try {
      const res = await apiFetch<CustomerDetailResponse>(
        `/api/admin/withdrawal-restrictions/customers/${encodeURIComponent(userId)}`
      );
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customer details.');
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const params = new URLSearchParams();
      if (historySearch.trim()) params.set('email', historySearch.trim());
      if (historyActionFilter !== 'ALL') params.set('action', historyActionFilter);
      const qs = params.toString();
      const res = await apiFetch<HistoryResponse>(
        `/api/admin/withdrawal-restrictions/history${qs ? `?${qs}` : ''}`
      );
      setHistoryRows(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load restriction audit history.');
    } finally {
      setLoadingHistory(false);
    }
  }, [historyActionFilter, historySearch]);

  useEffect(() => {
    void loadCustomers();
  }, [statusFilter]);

  useEffect(() => {
    if (selectedUserId) {
      void loadCustomerDetail(selectedUserId);
    } else {
      setDetail(null);
    }
  }, [selectedUserId, loadCustomerDetail]);

  useEffect(() => {
    if (subView === 'HISTORY') {
      void loadHistory();
    }
  }, [subView, historyActionFilter, loadHistory]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void loadCustomers({ q: emailQuery, status: statusFilter });
  }

  function openAssignedGroupModal() {
    const existing = assignedGroup.policy;
    setGroupReason(existing?.reason || 'Assigned Account Withdrawal Review');
    setGroupRestrictionType(existing?.restrictionType || 'TEMPORARY');
    setGroupMessage(existing?.disclaimerMessage || DEFAULT_DISCLAIMER_TEMPLATE);
    setGroupPreviewMode(false);
    setGroupModalOpen(true);
  }

  useEffect(() => {
    if (!autoOpenAssignedGroupModal || loadingList) return;
    openAssignedGroupModal();
    onAssignedGroupModalOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenAssignedGroupModal, loadingList]);

  async function handleSaveAssignedGroupRestriction(e: FormEvent) {
    e.preventDefault();
    const trimmedReason = groupReason.trim();
    const trimmedMessage = groupMessage.trim();
    if (trimmedReason.length < 3) {
      setError('Please enter a clear restriction reason (at least 3 characters).');
      return;
    }
    if (trimmedMessage.length < 10) {
      setError(
        'Please write the message your assigned users should see on the withdrawal page (at least 10 characters).'
      );
      return;
    }
    setGroupSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        policy: AssignedGroupWithdrawalRestriction;
        affectedUsersCount: number;
        message: string;
      }>('/api/admin/withdrawal-restrictions/assigned-group/restrict', {
        method: 'POST',
        body: JSON.stringify({
          reason: trimmedReason,
          disclaimerMessage: trimmedMessage,
          restrictionType: groupRestrictionType,
        }),
      });
      setAssignedGroup((prev) => ({
        ...prev,
        assignedUsersCount: res.affectedUsersCount,
        policy: res.policy,
      }));
      onAssignedGroupChanged?.(res.policy);
      setGroupModalOpen(false);
      setGroupPreviewMode(false);
      setNotice(res.message);
      await loadCustomers();
      if (selectedUserId) {
        await loadCustomerDetail(selectedUserId);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to restrict withdrawals for your assigned users.'
      );
    } finally {
      setGroupSubmitting(false);
    }
  }

  async function handleRestoreAssignedGroupRestriction(e: FormEvent) {
    e.preventDefault();
    setGroupSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        policy: AssignedGroupWithdrawalRestriction;
        affectedUsersCount: number;
        message: string;
      }>('/api/admin/withdrawal-restrictions/assigned-group/restore', {
        method: 'POST',
        body: JSON.stringify({ resolutionNote: groupResolutionNote.trim() }),
      });
      setAssignedGroup((prev) => ({
        ...prev,
        assignedUsersCount: res.affectedUsersCount,
        policy: res.policy,
      }));
      onAssignedGroupChanged?.(res.policy);
      setGroupRestoreModalOpen(false);
      setGroupResolutionNote('');
      setNotice(res.message);
      await loadCustomers();
      if (selectedUserId) {
        await loadCustomerDetail(selectedUserId);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to restore withdrawals for your assigned users.'
      );
    } finally {
      setGroupSubmitting(false);
    }
  }

  function openRestrictModal() {
    setSelectedReasonPreset(PRESET_RESTRICTION_REASONS[0]);
    setCustomReason('');
    setRestrictionType('MANUAL_REVIEW');
    setDisclaimerDraft(DEFAULT_DISCLAIMER_TEMPLATE);
    setPreviewMode(false);
    setModalMode('RESTRICT');
  }

  function openEditModal() {
    const active = detail?.customer.restriction;
    if (!active) return;
    const isPreset = PRESET_RESTRICTION_REASONS.includes(active.reason);
    setSelectedReasonPreset(isPreset ? active.reason : '__CUSTOM__');
    setCustomReason(isPreset ? '' : active.reason);
    setRestrictionType(active.restrictionType);
    setDisclaimerDraft(active.disclaimerMessage);
    setPreviewMode(false);
    setModalMode('EDIT');
  }

  const effectiveReason = useMemo(() => {
    if (selectedReasonPreset === '__CUSTOM__') return customReason.trim();
    return selectedReasonPreset;
  }, [selectedReasonPreset, customReason]);

  async function handleSaveRestriction(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    if (effectiveReason.length < 3) {
      setError('Please select or enter a clear restriction reason (at least 3 characters).');
      return;
    }
    if (disclaimerDraft.trim().length < 15) {
      setError('Please enter a custom disclaimer message (at least 15 characters).');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const targetId = detail.customer.id;
      const endpoint =
        modalMode === 'EDIT'
          ? `/api/admin/withdrawal-restrictions/${encodeURIComponent(targetId)}/disclaimer`
          : `/api/admin/withdrawal-restrictions/${encodeURIComponent(targetId)}/restrict`;
      const method = modalMode === 'EDIT' ? 'PUT' : 'POST';

      const res = await apiFetch<{ message: string }>(endpoint, {
        method,
        body: JSON.stringify({
          reason: effectiveReason,
          disclaimerMessage: disclaimerDraft.trim(),
          restrictionType,
        }),
      });

      setModalMode(null);
      setPreviewMode(false);
      setNotice(res.message);
      await Promise.all([loadCustomers(), loadCustomerDetail(targetId), loadHistory()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save withdrawal restriction.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmRestore(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const targetId = detail.customer.id;
      const res = await apiFetch<{ message: string }>(
        `/api/admin/withdrawal-restrictions/${encodeURIComponent(targetId)}/restore`,
        {
          method: 'POST',
          body: JSON.stringify({ resolutionNote: resolutionNote.trim() }),
        }
      );
      setRestoreModalOpen(false);
      setResolutionNote('');
      setNotice(res.message);
      await Promise.all([loadCustomers(), loadCustomerDetail(targetId), loadHistory()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore withdrawal access.');
    } finally {
      setSubmitting(false);
    }
  }

  const activeCustomer = detail?.customer ?? null;
  const isRestricted = activeCustomer?.withdrawalAccessStatus === 'RESTRICTED';

  return (
    <div className="space-y-5">
      {/* Header Banner — STRIKEBET Red / Black / White */}
      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 bg-[#111317] px-5 py-4 text-white dark:border-neutral-800">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E41827] text-white shadow-sm">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-extrabold tracking-tight text-white">
                  Withdrawal Restrictions
                </h2>
                <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-neutral-200">
                  {isMainAdmin ? 'Main Admin · Full Platform Oversight' : 'Sub-Admin · Assigned Network'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-neutral-300">
                Search customer accounts by email, manage withdrawal access controls, publish custom disclaimers, and audit every restriction action.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadCustomers();
                if (selectedUserId) void loadCustomerDetail(selectedUserId);
                if (subView === 'HISTORY') void loadHistory();
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-white transition hover:bg-white/10"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Metrics + Wallet Protection Guarantee */}
        <div className="grid grid-cols-1 gap-3 border-b border-neutral-200 bg-neutral-50/70 p-4 sm:grid-cols-3 dark:border-neutral-800 dark:bg-[#0D0F13]">
          <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-[#14161D]">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Managed Customers
            </div>
            <div className="mt-1 font-mono text-xl font-black text-neutral-900 tabular-nums dark:text-white">
              {summary.totalManagedCustomers}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Active Withdrawal Access
            </div>
            <div className="mt-1 font-mono text-xl font-black text-emerald-700 tabular-nums dark:text-emerald-400">
              {summary.activeCount}
            </div>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 dark:border-red-900/50 dark:bg-red-950/25">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#E41827] dark:text-red-400">
              Currently Restricted
            </div>
            <div className="mt-1 font-mono text-xl font-black text-[#E41827] tabular-nums dark:text-red-400">
              {summary.restrictedCount}
            </div>
          </div>
        </div>

        {/* Wallet Protection Policy Notice + Sub-view Switch */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#0D9737]" />
            <span>
              Wallet balances, deposits, bets, and legitimate pending withdrawals are never deducted or confiscated when restricting withdrawals.
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSubView('CONTROLS')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                subView === 'CONTROLS'
                  ? 'bg-[#E41827] text-white'
                  : 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#171921] dark:text-neutral-300'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Customer Controls</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('HISTORY')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                subView === 'HISTORY'
                  ? 'bg-[#111317] text-white dark:bg-white dark:text-[#111317]'
                  : 'border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#171921] dark:text-neutral-300'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Restriction History</span>
            </button>
          </div>
        </div>
      </div>

      {/* SCOPED ASSIGNED USERS WITHDRAWAL RESTRICTION CONTROL */}
      <div
        className={`overflow-hidden rounded-2xl border shadow-sm ${
          assignedGroup.policy?.active
            ? 'border-red-300 bg-red-50/70 dark:border-red-900/70 dark:bg-red-950/20'
            : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                  assignedGroup.policy?.active
                    ? 'bg-[#E41827] text-white'
                    : 'bg-neutral-900 text-white dark:bg-white/10'
                }`}
              >
                <Users className="h-4 w-4" />
              </span>
              <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
                Restrict Withdrawals for My Assigned Users Only
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                  assignedGroup.policy?.active
                    ? 'bg-[#E41827] text-white'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {assignedGroup.policy?.active ? 'Assigned Users Restricted' : 'Withdrawals Active'}
              </span>
              <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px] font-bold text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                {assignedGroup.assignedUsersCount} Assigned User
                {assignedGroup.assignedUsersCount === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {assignedGroup.scopeLabel}. Restricting here blocks withdrawals and publishes your custom notice on the withdrawal page for{' '}
              <strong className="text-neutral-900 dark:text-white">your assigned users only</strong>{' '}
              — users belonging to other admins are never affected.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {assignedGroup.policy?.active ? (
              <>
                <button
                  type="button"
                  onClick={openAssignedGroupModal}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-4 text-xs font-extrabold text-neutral-900 shadow-sm transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#191C24] dark:text-white dark:hover:bg-neutral-800"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit Published Message</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGroupResolutionNote('');
                    setGroupRestoreModalOpen(true);
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0D9737] px-4 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0A812E]"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>Restore Assigned Users&apos; Withdrawals</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={openAssignedGroupModal}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#E41827] px-4 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#C61320]"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Restrict My Assigned Users&apos; Withdrawals</span>
              </button>
            )}
          </div>
        </div>

        {assignedGroup.policy?.active && (
          <div className="border-t border-red-200 bg-white/90 px-4 py-3.5 sm:px-5 dark:border-red-900/50 dark:bg-[#14161D]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-extrabold uppercase tracking-wider text-[#E41827]">
                Live Message Shown on Your Assigned Users&apos; Withdrawal Page
              </span>
              <span className="text-neutral-500 dark:text-neutral-400">
                Updated {formatDateTime(assignedGroup.policy.updatedAt)} · Reason:{' '}
                <strong className="text-neutral-800 dark:text-neutral-200">
                  {assignedGroup.policy.reason}
                </strong>
              </span>
            </div>
            <p className="mt-1.5 whitespace-pre-line rounded-lg border border-red-200/80 bg-red-50/50 px-3.5 py-2.5 text-xs leading-relaxed text-neutral-900 dark:border-red-900/40 dark:bg-red-950/20 dark:text-neutral-100">
              {assignedGroup.policy.disclaimerMessage}
            </p>
          </div>
        )}
      </div>

      {/* Inline Feedback */}
      {error && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 dark:border-red-900/60 dark:bg-red-950/35 dark:text-red-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E41827]" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9737]" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* VIEW 1: CUSTOMER SEARCH + CONTROL PANEL */}
      {subView === 'CONTROLS' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Customer Search & Directory */}
          <div className="space-y-3 lg:col-span-5">
            <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
              <form onSubmit={handleSearchSubmit} className="space-y-2.5">
                <label
                  htmlFor="wr-customer-search"
                  className="block text-xs font-bold text-neutral-800 dark:text-neutral-200"
                >
                  Search Customer by Registered Email
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                    <input
                      id="wr-customer-search"
                      type="text"
                      value={emailQuery}
                      onChange={(e) => setEmailQuery(e.target.value)}
                      placeholder="customer@example.com or Account ID..."
                      className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-10 shrink-0 rounded-lg bg-[#111317] px-3.5 text-xs font-bold text-white transition hover:bg-neutral-800 dark:bg-[#E41827] dark:hover:bg-[#C81421]"
                  >
                    Search
                  </button>
                </div>

                {/* Status Filter */}
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  {(
                    [
                      ['ALL', 'All'],
                      ['RESTRICTED', 'Restricted'],
                      ['ACTIVE', 'Active'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`h-8 rounded-lg text-[11px] font-bold transition-colors ${
                        statusFilter === val
                          ? val === 'RESTRICTED'
                            ? 'bg-[#E41827] text-white'
                            : 'bg-[#111317] text-white dark:bg-white dark:text-[#111317]'
                          : 'border border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-[#181B22] dark:text-neutral-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </form>

              {/* Customer Results List */}
              <div className="mt-3 max-h-[540px] divide-y divide-neutral-200 overflow-y-auto rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                {loadingList ? (
                  <div className="p-6 text-center text-xs text-neutral-500">
                    Loading customer accounts...
                  </div>
                ) : customers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-neutral-500">
                    No matching customers found within your management scope.
                  </div>
                ) : (
                  customers.map((c) => {
                    const selected = c.id === selectedUserId;
                    const restricted = c.withdrawalAccessStatus === 'RESTRICTED';
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedUserId(c.id);
                          setError(null);
                        }}
                        className={`w-full px-3.5 py-3 text-left transition-colors ${
                          selected
                            ? 'bg-red-50/80 dark:bg-[#E41827]/15'
                            : 'bg-white hover:bg-neutral-50 dark:bg-[#121216] dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-neutral-900 dark:text-white">
                              {c.fullName || 'Unnamed Customer'}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                              {c.email}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                              restricted
                                ? 'bg-[#E41827] text-white'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {restricted ? 'Restricted' : 'Active'}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span className="font-mono">{c.accountId}</span>
                          <span className="font-mono font-bold text-neutral-900 tabular-nums dark:text-neutral-200">
                            {formatGhs(c.availableBalanceGhs)}
                          </span>
                        </div>
                        {c.pendingWithdrawalsCount > 0 && (
                          <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                            {c.pendingWithdrawalsCount} pending withdrawal
                            {c.pendingWithdrawalsCount > 1 ? 's' : ''} ({formatGhs(c.pendingWithdrawalsGhs)})
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Selected Customer Control & Withdrawal Panel */}
          <div className="space-y-4 lg:col-span-7">
            {loadingDetail ? (
              <div className="rounded-2xl border border-neutral-200 bg-white p-10 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:bg-[#121216]">
                Loading customer wallet and withdrawal details...
              </div>
            ) : !activeCustomer || !detail ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center dark:border-neutral-700 dark:bg-[#121216]">
                <UserIcon className="mx-auto h-8 w-8 text-neutral-400" />
                <p className="mt-2 text-sm font-bold text-neutral-800 dark:text-neutral-200">
                  Select a Customer Account
                </p>
                <p className="mt-1 text-xs text-neutral-500">
                  Search by registered email on the left to inspect wallet balances, pending withdrawals, and withdrawal access controls.
                </p>
              </div>
            ) : (
              <>
                {/* Customer Identity & Withdrawal Access Card */}
                <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200 p-4 dark:border-neutral-800">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-neutral-900 dark:text-white">
                          {activeCustomer.fullName}
                        </h3>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            activeCustomer.accountStatus === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          Account: {activeCustomer.accountStatus}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Mail className="h-3.5 w-3.5 text-neutral-400" />
                          {activeCustomer.email}
                        </span>
                        <span className="font-mono text-[11px]">
                          ID: {activeCustomer.accountId} ({activeCustomer.id})
                        </span>
                      </div>
                    </div>

                    {/* Withdrawal Status Indicator */}
                    <div
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide ${
                        isRestricted
                          ? 'bg-[#E41827] text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isRestricted ? (
                        <>
                          <Lock className="h-3.5 w-3.5" />
                          <span>Withdrawals Restricted</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5" />
                          <span>Withdrawals Active</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Balance Strip */}
                  <div className="grid grid-cols-2 gap-3 border-b border-neutral-200 bg-neutral-50/70 p-4 sm:grid-cols-4 dark:border-neutral-800 dark:bg-[#0D0F13]">
                    <div>
                      <div className="text-[11px] font-medium text-neutral-500">Available Balance</div>
                      <div className="mt-0.5 font-mono text-sm font-black text-neutral-900 tabular-nums dark:text-white">
                        {formatGhs(detail.wallet.availableBalance)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-neutral-500">Pending Escrow</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-amber-600 tabular-nums dark:text-amber-400">
                        {formatGhs(detail.wallet.pendingBalance)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-neutral-500">Total Withdrawn</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-neutral-800 tabular-nums dark:text-neutral-200">
                        {formatGhs(detail.wallet.totalWithdrawals)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-neutral-500">Pending Requests</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-neutral-800 tabular-nums dark:text-neutral-200">
                        {detail.pendingWithdrawals.length} ({formatGhs(activeCustomer.pendingWithdrawalsGhs)})
                      </div>
                    </div>
                  </div>

                  {/* Active Restriction Banner + Action Controls */}
                  <div className="p-4 space-y-4">
                    {isRestricted && activeCustomer.restriction ? (
                      <div className="rounded-xl border-2 border-[#E41827]/40 bg-red-50/70 p-4 dark:border-red-900/70 dark:bg-red-950/25">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-[#E41827] dark:text-red-400">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            <span>Active Restriction Details</span>
                          </div>
                          <span className="rounded bg-[#111317] px-2 py-0.5 text-[10px] font-bold text-white">
                            {restrictionTypeLabel(activeCustomer.restriction.restrictionType)}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                          <div>
                            <span className="text-neutral-500">Reason: </span>
                            <span className="font-bold text-neutral-900 dark:text-white">
                              {activeCustomer.restriction.reason}
                            </span>
                          </div>
                          <div>
                            <span className="text-neutral-500">Applied: </span>
                            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                              {formatDateTime(activeCustomer.restriction.restrictedAt)}
                            </span>
                          </div>
                          <div className="sm:col-span-2">
                            <span className="text-neutral-500">Applied By: </span>
                            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                              {activeCustomer.restriction.restrictedByEmail || 'Admin'} (
                              {activeCustomer.restriction.restrictedByRole || 'ADMIN'})
                            </span>
                          </div>
                        </div>

                        <div className="mt-3 rounded-lg border border-red-200 bg-white p-3 dark:border-red-900/50 dark:bg-[#14161D]">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                            Published Customer Disclaimer Message
                          </div>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-neutral-800 dark:text-neutral-200">
                            {activeCustomer.restriction.disclaimerMessage}
                          </p>
                        </div>

                        {activeCustomer.restriction.source === 'ASSIGNED_ADMIN_GROUP' ? (
                          <div className="mt-4 space-y-2.5">
                            <div className="rounded-lg border border-red-200 bg-red-50/80 px-3 py-2 text-[11px] font-semibold text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                              Active via your Assigned Users Withdrawal Restriction policy. Editing or restoring updates all users assigned to this admin scope.
                            </div>
                            {activeCustomer.canModifyRestriction && (
                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={openAssignedGroupModal}
                                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-bold text-neutral-900 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#191C24] dark:text-white dark:hover:bg-neutral-800"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Edit Published Message</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGroupResolutionNote('');
                                    setGroupRestoreModalOpen(true);
                                  }}
                                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0D9737] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#0A812E]"
                                >
                                  <Unlock className="h-3.5 w-3.5" />
                                  <span>Restore Assigned Users&apos; Withdrawals</span>
                                </button>
                              </div>
                            )}
                          </div>
                        ) : activeCustomer.canModifyRestriction ? (
                          <div className="mt-4 flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              onClick={openEditModal}
                              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-bold text-neutral-900 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#191C24] dark:text-white dark:hover:bg-neutral-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>Edit Disclaimer</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResolutionNote('');
                                setRestoreModalOpen(true);
                              }}
                              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0D9737] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#0A812E]"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              <span>Restore Withdrawal Access</span>
                            </button>
                          </div>
                        ) : (
                          <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                            This restriction was applied by{' '}
                            {activeCustomer.restriction.restrictedByEmail} (
                            {activeCustomer.restriction.restrictedByRole}). Only the Main Admin or the original restricting administrator can edit or restore it.
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-[#171921]">
                        <div>
                          <div className="text-xs font-bold text-neutral-900 dark:text-white">
                            Withdrawal Access Is Currently Active
                          </div>
                          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                            Restrict withdrawals only when there is a documented violation of website protocols or an active compliance review.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={openRestrictModal}
                          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-[#E41827] px-4 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#C61320]"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>Restrict Withdrawals</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Withdrawal History & Pending Requests Card */}
                <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                  <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
                    <div className="flex items-center gap-2">
                      <WalletIcon className="h-4 w-4 text-[#E41827]" />
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-neutral-900 dark:text-white">
                        Withdrawal History &amp; Pending Requests
                      </h4>
                    </div>
                    <span className="text-[11px] font-semibold text-neutral-500">
                      {detail.withdrawals.length} record{detail.withdrawals.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-[#161820]">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Reference &amp; Date</th>
                          <th className="px-3 py-2.5 font-semibold">Method &amp; Account</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {detail.withdrawals.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-6 text-center text-neutral-500">
                              No withdrawal requests submitted by this customer yet.
                            </td>
                          </tr>
                        ) : (
                          detail.withdrawals.map((w) => (
                            <tr key={w.id}>
                              <td className="px-4 py-2.5">
                                <div className="font-mono font-bold text-neutral-900 dark:text-white">
                                  {w.reference}
                                </div>
                                <div className="text-[10px] text-neutral-500">
                                  {formatDateTime(w.createdAt)}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-neutral-700 dark:text-neutral-300">
                                <div className="font-semibold">{w.providerCode}</div>
                                <div className="text-[11px] text-neutral-500">{w.accountDetails}</div>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                                {formatGhs(w.amountGhs)}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <span
                                  className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                    w.status === 'PENDING_REVIEW'
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                      : w.status === 'PAID' || w.status === 'APPROVED'
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                  }`}
                                >
                                  {w.status}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Customer Restriction Audit Trail */}
                {detail.history.length > 0 && (
                  <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
                    <div className="flex items-center gap-2 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
                      <FileText className="h-4 w-4 text-neutral-500" />
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-neutral-900 dark:text-white">
                        Customer Restriction Audit Log ({detail.history.length})
                      </h4>
                    </div>
                    <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {detail.history.slice(0, 8).map((entry) => (
                        <div key={entry.id} className="space-y-1.5 px-4 py-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                  entry.action === 'RESTRICTED'
                                    ? 'bg-[#E41827] text-white'
                                    : entry.action === 'RESTORED'
                                      ? 'bg-[#0D9737] text-white'
                                      : 'bg-neutral-800 text-white dark:bg-neutral-700'
                                }`}
                              >
                                {entry.action.replace('_', ' ')}
                              </span>
                              <span className="font-mono text-[11px] text-neutral-500">
                                {entry.previousStatus} → {entry.newStatus}
                              </span>
                            </div>
                            <span className="text-[11px] text-neutral-500">
                              {formatDateTime(entry.createdAt)}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-700 dark:text-neutral-300">
                            <span className="font-semibold">Admin:</span> {entry.actorEmail} (
                            {entry.actorRole}) · <span className="font-semibold">Reason:</span>{' '}
                            {entry.reason}
                          </div>
                          {entry.resolutionNote && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              <span className="font-semibold">Resolution:</span>{' '}
                              {entry.resolutionNote}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        /* VIEW 2: COMPLETE RESTRICTION AUDIT HISTORY TABLE */
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121216]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 p-4 dark:border-neutral-800">
            <div>
              <h3 className="text-sm font-extrabold text-neutral-900 dark:text-white">
                Permanent Withdrawal Restriction Audit History
              </h3>
              <p className="mt-0.5 text-xs text-neutral-500">
                {isMainAdmin
                  ? 'Full platform audit trail across all Main Admin and Sub-Admin actions.'
                  : 'Complete audit trail for customers within your assigned management network.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadHistory();
                  }}
                  placeholder="Filter by customer or admin email..."
                  className="h-9 w-56 rounded-lg border border-neutral-300 bg-white pl-8 pr-3 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                />
              </div>
              <select
                value={historyActionFilter}
                onChange={(e) =>
                  setHistoryActionFilter(
                    e.target.value as 'ALL' | 'RESTRICTED' | 'DISCLAIMER_UPDATED' | 'RESTORED'
                  )
                }
                aria-label="Filter history by action"
                className="h-9 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-800 outline-none dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
              >
                <option value="ALL">All Actions</option>
                <option value="RESTRICTED">Restricted</option>
                <option value="DISCLAIMER_UPDATED">Disclaimer Updated</option>
                <option value="RESTORED">Restored</option>
              </select>
              <button
                type="button"
                onClick={() => void loadHistory()}
                className="h-9 rounded-lg bg-[#111317] px-3 text-xs font-bold text-white hover:bg-neutral-800 dark:bg-[#E41827]"
              >
                Filter
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-[#161820]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Customer</th>
                  <th className="px-3 py-3 font-semibold">Action &amp; Status</th>
                  <th className="px-3 py-3 font-semibold">Reason &amp; Disclaimer</th>
                  <th className="px-3 py-3 font-semibold">Restricted By / Date</th>
                  <th className="px-4 py-3 font-semibold">Restored By / Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {loadingHistory ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
                      Loading permanent audit trail...
                    </td>
                  </tr>
                ) : historyRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
                      No withdrawal restriction actions recorded yet.
                    </td>
                  </tr>
                ) : (
                  historyRows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="font-bold text-neutral-900 dark:text-white">
                          {row.userEmail}
                        </div>
                        <div className="mt-0.5 text-[11px] text-neutral-500">
                          {row.userFullName} · <span className="font-mono">{row.userAccountId}</span>
                        </div>
                        <div className="font-mono text-[10px] text-neutral-400">{row.userId}</div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                            row.action === 'RESTRICTED'
                              ? 'bg-[#E41827] text-white'
                              : row.action === 'RESTORED'
                                ? 'bg-[#0D9737] text-white'
                                : 'bg-[#111317] text-white dark:bg-neutral-700'
                          }`}
                        >
                          {row.action.replace('_', ' ')}
                        </span>
                        <div className="mt-1 font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                          {row.previousStatus} → {row.newStatus}
                        </div>
                        <div className="mt-0.5 text-[10px] text-neutral-500">
                          {restrictionTypeLabel(row.restrictionType)}
                        </div>
                        <div className="mt-1 text-[10px] text-neutral-400">
                          Actor: {row.actorEmail} ({row.actorRole})
                        </div>
                      </td>
                      <td className="max-w-xs px-3 py-3">
                        <div className="font-bold text-neutral-900 dark:text-white">
                          {row.reason}
                        </div>
                        <p className="mt-1 whitespace-pre-line text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400">
                          {row.disclaimerMessage}
                        </p>
                        {row.resolutionNote && (
                          <div className="mt-1.5 rounded bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                            Resolution: {row.resolutionNote}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[11px]">
                        <div className="font-semibold text-neutral-900 dark:text-white">
                          {row.restrictedByEmail || '—'}
                        </div>
                        {row.restrictedByRole && (
                          <div className="text-[10px] text-neutral-500">{row.restrictedByRole}</div>
                        )}
                        <div className="mt-1 text-neutral-500">
                          {formatDateTime(row.restrictedAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[11px]">
                        {row.restoredByEmail ? (
                          <>
                            <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {row.restoredByEmail}
                            </div>
                            {row.restoredByRole && (
                              <div className="text-[10px] text-neutral-500">
                                {row.restoredByRole}
                              </div>
                            )}
                            <div className="mt-1 text-neutral-500">
                              {formatDateTime(row.restoredAt)}
                            </div>
                          </>
                        ) : (
                          <span className="text-neutral-400">—</span>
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

      {/* MODAL 1: RESTRICT WITHDRAWALS / EDIT CUSTOM DISCLAIMER */}
      {modalMode && activeCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-neutral-200 bg-[#111317] px-5 py-4 text-white dark:border-neutral-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E41827]">
                  <Lock className="h-4 w-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold">
                    {modalMode === 'EDIT'
                      ? 'Edit Withdrawal Restriction Disclaimer'
                      : 'Confirm Withdrawal Restriction'}
                  </h3>
                  <p className="text-[11px] text-neutral-300">
                    {activeCustomer.fullName} · {activeCustomer.email} ({activeCustomer.accountId})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveRestriction}
              className="flex-1 space-y-4 overflow-y-auto p-5"
            >
              {/* Wallet Protection Confirmation */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                <strong>Wallet Protection Enforced:</strong> This action only blocks new withdrawal
                requests for this customer. Their current balance (
                <span className="font-mono font-bold">
                  {formatGhs(activeCustomer.availableBalanceGhs)}
                </span>
                ) and pending withdrawals remain completely untouched.
              </div>

              {/* Reason Selector */}
              <div className="space-y-2">
                <label
                  htmlFor="wr-reason-select"
                  className="block text-xs font-bold text-neutral-800 dark:text-neutral-200"
                >
                  Restriction Reason <span className="text-[#E41827]">*</span>
                </label>
                <select
                  id="wr-reason-select"
                  value={selectedReasonPreset}
                  onChange={(e) => setSelectedReasonPreset(e.target.value)}
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs font-medium text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                >
                  {PRESET_RESTRICTION_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  <option value="__CUSTOM__">Other — Enter Custom Restriction Reason</option>
                </select>
                {selectedReasonPreset === '__CUSTOM__' && (
                  <input
                    type="text"
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    maxLength={200}
                    placeholder="Enter specific documented protocol violation or review reason..."
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                  />
                )}
              </div>

              {/* Restriction Type */}
              <div className="space-y-2">
                <span className="block text-xs font-bold text-neutral-800 dark:text-neutral-200">
                  Restriction Type <span className="text-[#E41827]">*</span>
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      [
                        'MANUAL_REVIEW',
                        'Requires Manual Review',
                        'Remains active until an authorized admin completes review and restores access.',
                      ],
                      [
                        'TEMPORARY',
                        'Temporary Restriction',
                        'Temporary hold pending customer verification or support follow-up.',
                      ],
                    ] as const
                  ).map(([val, title, desc]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRestrictionType(val)}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        restrictionType === val
                          ? 'border-[#E41827] bg-red-50/70 dark:border-[#E41827] dark:bg-red-950/25'
                          : 'border-neutral-200 bg-white hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#171921]'
                      }`}
                    >
                      <div className="text-xs font-extrabold text-neutral-900 dark:text-white">
                        {title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        {desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Disclaimer Editor + Preview Toggle */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="wr-disclaimer-editor"
                    className="text-xs font-bold text-neutral-800 dark:text-neutral-200"
                  >
                    Custom Customer Disclaimer Message <span className="text-[#E41827]">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDisclaimerDraft(DEFAULT_DISCLAIMER_TEMPLATE)}
                      className="text-[11px] font-semibold text-neutral-500 underline hover:text-neutral-900 dark:hover:text-white"
                    >
                      Insert Standard Template
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-bold text-neutral-800 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#191C24] dark:text-white"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{previewMode ? 'Back to Editor' : 'Preview Message'}</span>
                    </button>
                  </div>
                </div>

                {!previewMode ? (
                  <>
                    <textarea
                      id="wr-disclaimer-editor"
                      rows={6}
                      maxLength={2000}
                      value={disclaimerDraft}
                      onChange={(e) => setDisclaimerDraft(e.target.value)}
                      placeholder="Write the exact instructions and disclaimer that the customer will see on their withdrawal page..."
                      className="w-full rounded-xl border border-neutral-300 bg-white p-3.5 text-xs leading-relaxed text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                    />
                    <div className="flex items-center justify-between text-[11px] text-neutral-500">
                      <span>Displayed verbatim on the customer&apos;s Withdrawal page.</span>
                      <span className="font-mono">{disclaimerDraft.length} / 2000</span>
                    </div>
                  </>
                ) : (
                  /* Exact Customer View Preview */
                  <div className="overflow-hidden rounded-xl border-2 border-[#E41827] bg-white shadow-sm dark:bg-[#14161D]">
                    <div className="flex items-center gap-2 bg-[#E41827] px-4 py-2.5 text-white">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span className="text-xs font-extrabold uppercase tracking-wider">
                        WITHDRAWAL ACCESS RESTRICTED (PREVIEW)
                      </span>
                    </div>
                    <div className="space-y-3 p-4 text-xs">
                      <p className="font-bold text-neutral-900 dark:text-white">
                        Your withdrawal functionality is currently under review.
                      </p>
                      <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 whitespace-pre-line leading-relaxed text-neutral-900 dark:border-red-900/50 dark:bg-red-950/25 dark:text-neutral-100">
                        {disclaimerDraft.trim() || 'No message entered yet.'}
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 text-[11px] text-neutral-600 sm:grid-cols-2 dark:text-neutral-300">
                        <div>
                          <span className="font-bold text-neutral-900 dark:text-white">Status:</span>{' '}
                          {restrictionType === 'TEMPORARY'
                            ? 'Temporarily Restricted'
                            : 'Under Review'}
                        </div>
                        <div>
                          <span className="font-bold text-neutral-900 dark:text-white">Reason:</span>{' '}
                          {effectiveReason || '—'}
                        </div>
                        <div className="sm:col-span-2 flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-neutral-400" />
                          <span>
                            Applied: {formatDateTime(new Date().toISOString())}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-neutral-500">
                        <strong>What to do next:</strong> Follow the instructions above or contact
                        customer support.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  disabled={submitting}
                  className="h-10 rounded-lg border border-neutral-300 px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#E41827] px-5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#C61320] disabled:opacity-60"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>
                    {submitting
                      ? 'Saving...'
                      : modalMode === 'EDIT'
                        ? 'Save & Publish Disclaimer'
                        : 'Confirm & Restrict Withdrawals'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: RESTORE WITHDRAWAL ACCESS CONFIRMATION */}
      {restoreModalOpen && activeCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            <div className="flex items-center justify-between border-b border-neutral-200 bg-[#111317] px-5 py-4 text-white dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <Unlock className="h-4 w-4 text-[#0D9737]" />
                <h3 className="text-sm font-extrabold">Restore Withdrawal Access</h3>
              </div>
              <button
                type="button"
                onClick={() => setRestoreModalOpen(false)}
                aria-label="Close restore modal"
                className="rounded-lg p-1 text-neutral-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRestore} className="space-y-4 p-5">
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                Restore full withdrawal access for{' '}
                <strong className="text-neutral-900 dark:text-white">
                  {activeCustomer.fullName} ({activeCustomer.email})
                </strong>
                ? The customer will immediately be able to submit withdrawal requests again subject
                to normal platform withdrawal checks.
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="wr-resolution-note"
                  className="block text-xs font-bold text-neutral-800 dark:text-neutral-200"
                >
                  Resolution Note (Recorded in Permanent Audit Trail)
                </label>
                <textarea
                  id="wr-resolution-note"
                  rows={3}
                  maxLength={500}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="e.g., Customer completed KYC verification and compliance review passed."
                  className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-xs text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestoreModalOpen(false)}
                  disabled={submitting}
                  className="h-10 rounded-lg border border-neutral-300 px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0D9737] px-4 text-xs font-extrabold text-white shadow-sm hover:bg-[#0A812E] disabled:opacity-60"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>{submitting ? 'Restoring...' : 'Confirm Restore Access'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: RESTRICT ASSIGNED USERS & PUBLISH WITHDRAWAL PAGE MESSAGE */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-200 bg-[#111317] px-5 py-4 text-white dark:border-neutral-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E41827] text-white">
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold">
                    {assignedGroup.policy?.active
                      ? "Update Published Withdrawal Notice (Assigned Users Only)"
                      : "Restrict Withdrawals for Your Assigned Users Only"}
                  </h3>
                  <p className="text-[11px] text-neutral-300">
                    {assignedGroup.scopeLabel} · {assignedGroup.assignedUsersCount} assigned user
                    {assignedGroup.assignedUsersCount === 1 ? '' : 's'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                aria-label="Close assigned users restriction modal"
                className="rounded-lg p-1.5 text-neutral-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAssignedGroupRestriction} className="space-y-4 p-5">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-emerald-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9737]" />
                <div>
                  <strong>Strict Scope Isolation:</strong> Only users assigned to your account will have withdrawals restricted and see your message on their Withdrawal page. Users assigned to other admins will not be affected, and no wallet balances will be modified.
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="wr-group-reason"
                    className="block text-xs font-bold text-neutral-800 dark:text-neutral-200"
                  >
                    Restriction Reason
                  </label>
                  <input
                    id="wr-group-reason"
                    type="text"
                    required
                    minLength={3}
                    maxLength={200}
                    value={groupReason}
                    onChange={(e) => setGroupReason(e.target.value)}
                    placeholder="e.g., Assigned Account Verification & Settlement Review"
                    className="h-10 w-full rounded-xl border border-neutral-300 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-bold text-neutral-800 dark:text-neutral-200">
                    Restriction Duration / Mode
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['TEMPORARY', 'Temporary'],
                        ['MANUAL_REVIEW', 'Manual Review'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setGroupRestrictionType(val)}
                        className={`h-10 rounded-xl border text-xs font-bold transition ${
                          groupRestrictionType === val
                            ? 'border-[#E41827] bg-[#E41827]/10 text-[#E41827]'
                            : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-[#171921] dark:text-neutral-300'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="wr-group-message"
                    className="text-xs font-bold text-neutral-800 dark:text-neutral-200"
                  >
                    Message Published on Assigned Users&apos; Withdrawal Page
                  </label>
                  <button
                    type="button"
                    onClick={() => setGroupPreviewMode((p) => !p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1 text-[11px] font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>{groupPreviewMode ? 'Edit Message' : 'Preview Withdrawal Page'}</span>
                  </button>
                </div>

                {groupPreviewMode ? (
                  <div className="rounded-2xl border-2 border-[#E41827] bg-white p-4 shadow-sm dark:bg-[#14161D]">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E41827] text-white">
                        <ShieldAlert className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-black uppercase tracking-tight text-neutral-900 dark:text-white">
                            Withdrawal Temporarily Restricted
                          </h4>
                          <span className="rounded bg-[#111317] px-2 py-0.5 text-[10px] font-bold text-white">
                            {restrictionTypeLabel(groupRestrictionType)}
                          </span>
                        </div>
                        <div className="mt-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3 dark:border-red-900/50 dark:bg-red-950/25">
                          <p className="whitespace-pre-line text-xs leading-relaxed text-neutral-900 dark:text-neutral-100">
                            {groupMessage.trim() || 'Enter your message to preview how assigned users will see it.'}
                          </p>
                        </div>
                        <div className="mt-3 rounded-lg bg-neutral-100 px-3 py-2 text-center text-[11px] font-bold text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                          Withdraw Button Disabled Until Restriction Is Lifted
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <textarea
                    id="wr-group-message"
                    rows={5}
                    required
                    minLength={10}
                    maxLength={2000}
                    value={groupMessage}
                    onChange={(e) => setGroupMessage(e.target.value)}
                    placeholder="Write the exact message your assigned users should see when they open the Withdrawal page..."
                    className="w-full rounded-xl border border-neutral-300 bg-white p-3.5 text-xs leading-relaxed text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                  />
                )}
                <div className="flex items-center justify-between text-[11px] text-neutral-500">
                  <span>Displayed verbatim on your assigned users&apos; Withdrawal page.</span>
                  <span className="font-mono">{groupMessage.length}/2000</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setGroupModalOpen(false)}
                  disabled={groupSubmitting}
                  className="h-10 rounded-lg border border-neutral-300 px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={groupSubmitting}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#E41827] px-5 text-xs font-extrabold text-white shadow-sm hover:bg-[#C61320] disabled:opacity-60"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>
                    {groupSubmitting
                      ? 'Publishing...'
                      : assignedGroup.policy?.active
                        ? 'Update Published Message'
                        : 'Publish Message & Restrict Assigned Users'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: RESTORE ASSIGNED USERS' WITHDRAWALS CONFIRMATION */}
      {groupRestoreModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            <div className="flex items-center justify-between border-b border-neutral-200 bg-[#111317] px-5 py-4 text-white dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <Unlock className="h-4 w-4 text-[#0D9737]" />
                <h3 className="text-sm font-extrabold">Restore Assigned Users&apos; Withdrawals</h3>
              </div>
              <button
                type="button"
                onClick={() => setGroupRestoreModalOpen(false)}
                aria-label="Close assigned users restore modal"
                className="rounded-lg p-1 text-neutral-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRestoreAssignedGroupRestriction} className="space-y-4 p-5">
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                Restore withdrawal access for your{' '}
                <strong className="text-neutral-900 dark:text-white">
                  {assignedGroup.assignedUsersCount} assigned user
                  {assignedGroup.assignedUsersCount === 1 ? '' : 's'}
                </strong>
                ? The published notice will immediately be removed from their Withdrawal page (any separate individual compliance restrictions remain unaffected).
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="wr-group-resolution-note"
                  className="block text-xs font-bold text-neutral-800 dark:text-neutral-200"
                >
                  Resolution Note (Optional)
                </label>
                <textarea
                  id="wr-group-resolution-note"
                  rows={3}
                  maxLength={500}
                  value={groupResolutionNote}
                  onChange={(e) => setGroupResolutionNote(e.target.value)}
                  placeholder="e.g., Scheduled verification completed and withdrawals reopened."
                  className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-xs text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#171921] dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGroupRestoreModalOpen(false)}
                  disabled={groupSubmitting}
                  className="h-10 rounded-lg border border-neutral-300 px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={groupSubmitting}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0D9737] px-4 text-xs font-extrabold text-white shadow-sm hover:bg-[#0A812E] disabled:opacity-60"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>{groupSubmitting ? 'Restoring...' : 'Confirm Restore'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
