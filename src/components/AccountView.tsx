import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Bell,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Eye,
  EyeOff,
  FileCheck2,
  Gift,
  Headphones,
  HelpCircle,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  Ticket,
  User,
  UserCog,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import stadiumAccent from '../assets/images/strikebet_stadium_night_1797898394615.jpg';
import { apiFetch, formatGhs } from '../lib/api';
import { STRIKEBET_LOGO_URL } from '../lib/brand';
import type { AppView, NotificationItem, UserProfile, Wallet } from '../types';

interface AccountViewProps {
  user: UserProfile | null;
  wallet: Wallet | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onRequireAuth: () => void;
  onOpenRegister?: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onOpenAdmin?: () => void;
  onOpenSubAdmin?: () => void;
  onNavigate?: (view: AppView) => void;
}

interface LoginEntry {
  id: string;
  ipAddress: string;
  userAgent: string;
  success: boolean;
  createdAt: string;
}

interface SupportTicket {
  id: string;
  subject: string;
  message: string;
  status: string;
  adminReply: string | null;
  createdAt: string;
}

type AccountSection =
  | 'HUB'
  | 'PROFILE'
  | 'VERIFY'
  | 'RESPONSIBLE'
  | 'NOTIFICATIONS'
  | 'SUPPORT'
  | 'SECURITY';

export function AccountView({
  user,
  wallet,
  theme,
  onToggleTheme,
  onRequireAuth,
  onOpenRegister,
  onUserUpdated,
  onLogout,
  onOpenAdmin,
  onOpenSubAdmin,
  onNavigate,
}: AccountViewProps) {
  const [section, setSection] = useState<AccountSection>('HUB');
  const [hideBalance, setHideBalance] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [updateAppOpen, setUpdateAppOpen] = useState(false);
  const [guestSupportOpen, setGuestSupportOpen] = useState(false);

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [kycIdType, setKycIdType] = useState('Ghana Card');
  const [kycIdNumber, setKycIdNumber] = useState('');
  const [depositLimit, setDepositLimit] = useState(String(user?.dailyDepositLimitGhs ?? 5000));
  const [lossLimit, setLossLimit] = useState(String(user?.dailyLossLimitGhs ?? 2000));
  const [excludeDays, setExcludeDays] = useState('0');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginEntry[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onUserUpdatedRef = useRef(onUserUpdated);
  onUserUpdatedRef.current = onUserUpdated;

  useEffect(() => {
    if (!user?.id) return;
    setFullName(user.fullName);
    setPhone(user.phone);
    setDepositLimit(String(user.dailyDepositLimitGhs));
    setLossLimit(String(user.dailyLossLimitGhs));
    apiFetch<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((r) => setNotifications(r.notifications))
      .catch(() => {});
    apiFetch<{ history: LoginEntry[] }>('/api/auth/login-history')
      .then((r) => setLoginHistory(r.history))
      .catch(() => {});
    apiFetch<{ tickets: SupportTicket[] }>('/api/support')
      .then((r) => setTickets(r.tickets))
      .catch(() => {});
    apiFetch<{ user?: UserProfile; subAdmin?: { status?: string } | null }>('/api/auth/me')
      .then((r) => {
        if (!r?.user) return;
        const resolvedRole =
          r.subAdmin?.status === 'ACTIVE' && r.user.role === 'USER'
            ? 'SUB_ADMIN'
            : r.user.role;
        const normalizedUser =
          resolvedRole !== r.user.role ? { ...r.user, role: resolvedRole } : r.user;
        if (normalizedUser.role !== user.role) {
          onUserUpdatedRef.current(normalizedUser);
        }
      })
      .catch(() => {});
  }, [user?.id, user?.role]);

  const canOpenAdmin =
    user &&
    (user.role === 'ADMIN' ||
      user.role === 'SUB_ADMIN' ||
      user.email.toLowerCase() === 'nextwinservice@gmail.com');

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ user: UserProfile; sandboxPhoneCode?: string }>(
        '/api/auth/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ fullName, phone }),
        }
      );
      onUserUpdated(res.user);
      setNotice(
        res.sandboxPhoneCode
          ? `Profile updated. Sandbox phone verification code: ${res.sandboxPhoneCode}`
          : 'Profile updated successfully.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    }
  }

  async function sendCode(channel: 'EMAIL' | 'PHONE') {
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/send-verification', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate code.');
    }
  }

  async function confirmVerification(channel: 'EMAIL' | 'PHONE') {
    setNotice(null);
    setError(null);
    try {
      const url = channel === 'EMAIL' ? '/api/auth/verify-email' : '/api/auth/verify-phone';
      const code = channel === 'EMAIL' ? emailCode : phoneCode;
      const res = await apiFetch<{ user: UserProfile }>(url, {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      onUserUpdated(res.user);
      setNotice(`${channel === 'EMAIL' ? 'Email' : 'Phone'} verified successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    }
  }

  async function submitKyc(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/account/kyc', {
        method: 'POST',
        body: JSON.stringify({ idType: kycIdType, idNumber: kycIdNumber }),
      });
      onUserUpdated(res.user);
      setKycIdNumber('');
      setNotice('Identity document submitted for compliance review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'KYC submission failed.');
    }
  }

  async function saveLimits(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/account/responsible-gambling', {
        method: 'PUT',
        body: JSON.stringify({
          dailyDepositLimitGhs: Number(depositLimit),
          dailyLossLimitGhs: Number(lossLimit),
          selfExcludeDays: Number(excludeDays),
        }),
      });
      onUserUpdated(res.user);
      setExcludeDays('0');
      setNotice('Responsible gambling controls saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save controls.');
    }
  }

  async function createTicket(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      await apiFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({ subject, message }),
      });
      setSubject('');
      setMessage('');
      const r = await apiFetch<{ tickets: SupportTicket[] }>('/api/support');
      setTickets(r.tickets);
      setNotice('Support request submitted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit ticket.');
    }
  }

  async function markRead(id: string) {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }

  const totalDeposits = wallet?.totalDeposits ?? 0;
  const tierRoman = totalDeposits >= 5000 ? 'III' : totalDeposits >= 500 ? 'II' : 'I';
  const tierProgress =
    totalDeposits >= 5000
      ? 100
      : totalDeposits >= 500
        ? Math.min(100, Math.round(((totalDeposits - 500) / 4500) * 100))
        : Math.min(100, Math.round((totalDeposits / 500) * 100));
  const unreadCount = notifications.filter((n) => !n.read).length;

  function renderBrandFooter() {
    return (
      <>
        {/* 18+ Compliance Strip */}
        <div className="flex items-center justify-between bg-[#EAECEF] px-4 py-3 text-[12px] text-[#8E95A2]">
          <span className="inline-flex items-center gap-1.5 font-extrabold text-[#8E95A2]">
            <FileCheck2 className="h-4 w-4" />
            <span>18+</span>
          </span>
          <span>© 2026 STRIKEBET. All rights reserved.</span>
        </div>

        {/* Dark Brand & Payment Methods Footer */}
        <div className="bg-[#161B21] px-5 pb-8 pt-8 text-center text-white">
          <div className="flex items-center justify-center gap-3.5">
            <img
              src={STRIKEBET_LOGO_URL}
              alt="STRIKEBET Official Logo"
              className="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-red-600/50 shadow-md"
            />
            <span aria-hidden="true" className="h-10 w-px bg-white/30" />
            <div className="text-left text-[13px] font-semibold leading-tight text-white">
              <div className="font-display text-[17px] font-black italic tracking-wide text-white">
                STRIKE<span className="text-[#E50920]">BET</span>
              </div>
              <div className="text-[12px] text-neutral-300">Official Sports Betting Platform</div>
            </div>
          </div>

          <div className="mt-7 space-y-1">
            <p className="text-[12px] text-[#9AA2AE]">Instant Mobile Money Checkout</p>
            <p className="font-mono text-[20px] font-extrabold tracking-wide text-white tabular-nums">
              +233 · GHS
            </p>
            <p className="pt-1 text-[12px] text-[#9AA2AE]">Payment methods</p>
          </div>

          <div className="mx-auto mt-3.5 grid max-w-xs grid-cols-3 gap-2">
            {[
              { label: 'at', style: 'font-sans text-[15px] font-black tracking-tight' },
              { label: 'MTN', style: 'font-sans text-[12px] font-black italic tracking-wider' },
              { label: 'telecel', style: 'font-sans text-[13px] font-bold tracking-tight' },
              { label: 'VISA', style: 'font-sans text-[14px] font-black italic tracking-wider' },
              { label: 'Mastercard', style: 'font-sans text-[11px] font-bold tracking-tight' },
              { label: 'GTBank', style: 'font-sans text-[12px] font-bold tracking-tight' },
            ].map((pm) => (
              <div
                key={pm.label}
                className="flex h-9 items-center justify-center rounded-[4px] bg-[#212730] px-2 text-[#B4BCC8]"
              >
                <span className={pm.style}>{pm.label}</span>
              </div>
            ))}
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="-mx-4 -mt-5 max-w-xl overflow-hidden bg-white shadow-sm dark:bg-[#111419] sm:mx-auto lg:mt-0 lg:rounded-xl lg:border lg:border-neutral-200 dark:lg:border-neutral-800">
      {!user || section === 'HUB' ? (
        <>
          {/* Reference-Matched Dark Profile Hero */}
          <section className="relative overflow-hidden bg-[#161B21] px-4 pb-5 pt-5 text-white">
            {/* Top Profile / Login Row */}
            <div className="relative flex items-center justify-between gap-3">
              {user ? (
                <button
                  type="button"
                  onClick={() => setSection('PROFILE')}
                  className="flex min-w-0 items-center gap-3.5 text-left"
                >
                  <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[conic-gradient(from_180deg,#0EA5E9,#10B981,#FACC15,#2563EB,#0EA5E9)] p-[2px] shadow-md">
                    <div className="flex h-full w-full items-center justify-center rounded-full bg-black/30 text-sm font-black tracking-wide text-white">
                      {user.fullName.slice(0, 2).toUpperCase()}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <span className="flex items-center gap-1">
                      <span className="truncate text-[16px] font-bold tracking-wide text-white">
                        {user.fullName}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#9AA2AE]" />
                    </span>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#9AA2AE]">
                      <span>Tier {tierRoman}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate font-mono tabular-nums">{user.accountId}</span>
                    </div>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="flex min-h-[48px] items-center gap-3.5 text-left transition-opacity hover:opacity-90"
                >
                  <span className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[#2C313A] text-[#59606C]">
                    <User className="h-7 w-7 fill-current" />
                  </span>
                  <span className="flex items-center gap-1.5 text-[17px] font-bold text-white">
                    <span>Login to View</span>
                    <ChevronRight className="h-4 w-4 text-[#9AA2AE]" />
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-2 text-[14px] font-semibold text-white transition-colors hover:bg-white/10"
              >
                <span className="whitespace-nowrap">
                  {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
                </span>
                {theme === 'dark' ? (
                  <Moon className="h-5 w-5 fill-white text-white" />
                ) : (
                  <Sun className="h-5 w-5 text-amber-300" />
                )}
              </button>
            </div>

            {user && (
              <div className="relative mt-3 h-1 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#0D9737] transition-all"
                  style={{ width: `${Math.max(8, tierProgress)}%` }}
                />
              </div>
            )}

            {/* Total Balance Row */}
            <div className="relative mt-5 flex items-center justify-between">
              <span className="text-[14px] font-medium text-[#E5E7EB]">Total Balance</span>
              {user ? (
                <button
                  type="button"
                  onClick={() => setHideBalance((prev) => !prev)}
                  className="flex items-center gap-2"
                >
                  <span className="font-sans text-[23px] font-black tracking-tight tabular-nums text-white">
                    {hideBalance ? 'GHS ••••' : formatGhs(wallet?.availableBalance ?? 0)}
                  </span>
                  {hideBalance ? (
                    <EyeOff className="h-4 w-4 text-[#9AA2AE]" />
                  ) : (
                    <Eye className="h-4 w-4 text-[#9AA2AE]" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="font-sans text-[24px] font-black tracking-tight tabular-nums text-white"
                >
                  GHS --
                </button>
              )}
            </div>

            {/* Deposit & Withdraw Side-by-Side Buttons */}
            <div className="relative mt-4 grid grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => (user ? onNavigate?.('DEPOSIT') : onRequireAuth())}
                className="flex h-12 items-center justify-center gap-2 rounded-[5px] bg-[#0D9737] text-[15px] font-bold text-white transition hover:bg-[#0A812E] active:scale-[0.99]"
              >
                <WalletIcon className="h-5 w-5" />
                <span>Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => (user ? onNavigate?.('WITHDRAW') : onRequireAuth())}
                className="flex h-12 items-center justify-center gap-2 rounded-[5px] border border-[#1FA84D] bg-transparent text-[15px] font-bold text-[#12C457] transition hover:bg-[#0D9737]/15 active:scale-[0.99]"
              >
                <ArrowLeftRight className="h-5 w-5" />
                <span>Withdraw</span>
              </button>
            </div>

            {/* STRIKEBET Loyalty Banner */}
            <button
              type="button"
              onClick={() =>
                user ? onNavigate?.('PROMOTIONS') : onOpenRegister ? onOpenRegister() : onRequireAuth()
              }
              className="relative mt-5 flex h-13 w-full items-center justify-between overflow-hidden rounded-lg bg-[#2A313C] px-4 text-left ring-1 ring-white/10 transition hover:brightness-110"
            >
              <img
                src={stadiumAccent}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-y-0 left-0 h-full w-44 object-cover opacity-45"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#1D232C]/40 via-[#2A313C]/85 to-[#2A313C]"
              />
              <span className="relative z-10 font-sans text-[16px] font-black italic tracking-tight text-white">
                STRIKEBET Loyalty
              </span>
              <span className="relative z-10 flex items-center gap-1 text-[14px] font-bold text-[#14D15D]">
                <span>{user ? 'Earn Rewards' : 'Log in to join'}</span>
                <ChevronRight className="h-4 w-4 text-white" />
              </span>
            </button>

            {/* 3-Column Dark Quick Action Card */}
            <div className="relative mt-4 grid grid-cols-3 divide-x divide-white/10 rounded-xl bg-[#272D36] py-4 text-center">
              <button
                type="button"
                onClick={() => (user ? onNavigate?.('HISTORY') : onRequireAuth())}
                className="flex flex-col items-center justify-center gap-2 px-2 transition hover:opacity-90"
              >
                <Ticket className="h-6 w-6 text-white" strokeWidth={1.7} />
                <span className="text-[12px] font-medium leading-snug text-[#E5E7EB]">
                  Sports Bet
                  <br />
                  History
                </span>
              </button>
              <button
                type="button"
                onClick={() => (user ? onNavigate?.('DEPOSIT') : onRequireAuth())}
                className="flex flex-col items-center justify-center gap-2 px-2 transition hover:opacity-90"
              >
                <CircleDollarSign className="h-6 w-6 text-white" strokeWidth={1.7} />
                <span className="text-[12px] font-medium leading-snug text-[#E5E7EB]">
                  Transaction
                  <br />
                  Records
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('PROMOTIONS')}
                className="flex flex-col items-center justify-center gap-2 px-2 transition hover:opacity-90"
              >
                <Gift className="h-6 w-6 text-white" strokeWidth={1.7} />
                <span className="text-[12px] font-medium leading-snug text-[#E5E7EB]">
                  Gifts (0)
                  <br />
                  Lucky Wheel (0)
                </span>
              </button>
            </div>
          </section>

          {/* Theme-Aware Menu List Rows */}
          <div className="divide-y divide-[#ECEEF1] bg-white text-[#1F2937] dark:divide-neutral-800 dark:bg-[#14171E] dark:text-neutral-100">
            {(user
              ? [
                  {
                    icon: Headphones,
                    label: 'Customer Service',
                    rightText: 'Online 24/7',
                    onClick: () => setSection('SUPPORT'),
                  },
                  {
                    icon: HelpCircle,
                    label: 'How to play',
                    onClick: () => setHowToOpen(true),
                  },
                  {
                    icon: RefreshCw,
                    label: 'Update App',
                    onClick: () => setUpdateAppOpen(true),
                  },
                  {
                    icon: UserCog,
                    label: 'Profile & KYC Verification',
                    badge: user.kycStatus === 'VERIFIED' ? undefined : 'VERIFY',
                    badgeStyle: 'bg-[#E50920] text-white',
                    onClick: () => setSection('VERIFY'),
                  },
                  {
                    icon: ShieldCheck,
                    label: 'Responsible Gambling',
                    rightText: 'Limits',
                    onClick: () => setSection('RESPONSIBLE'),
                  },
                  {
                    icon: Bell,
                    label: 'Notification Center',
                    badge: unreadCount > 0 ? String(unreadCount) : undefined,
                    badgeStyle: 'bg-[#E0F2FE] text-[#0369A1]',
                    onClick: () => setSection('NOTIFICATIONS'),
                  },
                  {
                    icon: Settings,
                    label: 'Edit Profile Details',
                    onClick: () => setSection('PROFILE'),
                  },
                  {
                    icon: ShieldCheck,
                    label: 'Login History & Security',
                    onClick: () => setSection('SECURITY'),
                  },
                  {
                    icon: LogOut,
                    label: 'Sign Out',
                    danger: true,
                    onClick: onLogout,
                  },
                ]
              : [
                  {
                    icon: Headphones,
                    label: 'Customer Service',
                    rightText: 'Online 24/7',
                    onClick: () => setGuestSupportOpen(true),
                  },
                  {
                    icon: HelpCircle,
                    label: 'How to play',
                    onClick: () => setHowToOpen(true),
                  },
                  {
                    icon: RefreshCw,
                    label: 'Update App',
                    onClick: () => setUpdateAppOpen(true),
                  },
                ]
            ).map((row) => {
              const Icon = row.icon;
              return (
                <button
                  key={row.label}
                  type="button"
                  onClick={row.onClick}
                  className="flex h-14 w-full items-center justify-between px-4 text-left transition hover:bg-neutral-50 dark:hover:bg-white/[0.04]"
                >
                  <span className="flex items-center gap-3.5">
                    <Icon
                      className={`h-5 w-5 ${row.danger ? 'text-[#E50920]' : 'text-[#1F2937] dark:text-neutral-200'}`}
                      strokeWidth={1.8}
                    />
                    <span
                      className={`text-[15.5px] font-medium ${
                        row.danger ? 'text-[#E50920]' : 'text-[#1F2937] dark:text-neutral-100'
                      }`}
                    >
                      {row.label}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {'badge' in row && row.badge && (
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${row.badgeStyle}`}
                      >
                        {row.badge}
                      </span>
                    )}
                    {'rightText' in row && row.rightText && (
                      <span className="text-[14px] font-medium text-[#9CA3AF] dark:text-neutral-400">
                        {row.rightText}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[#9CA3AF] dark:text-neutral-500" />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Sub-Admin Console & Admin Controls directly under the Sign Out button */}
          {user && canOpenAdmin && (onOpenSubAdmin || onOpenAdmin) && (
            <div className="border-t-8 border-[#EAECEF] bg-[#111419] px-4 py-4 text-white dark:border-[#0B0D11]">
              {user.role === 'SUB_ADMIN' &&
              user.email.toLowerCase() !== 'nextwinservice@gmail.com' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">
                      Sub-Admin Console
                    </p>
                    <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                      My Sales
                    </span>
                  </div>
                  {onOpenSubAdmin && (
                    <button
                      type="button"
                      onClick={onOpenSubAdmin}
                      className="flex w-full items-center justify-between rounded-xl bg-[#E41827] px-4 py-3.5 text-left text-white shadow-sm transition hover:bg-red-700"
                    >
                      <span className="flex items-center gap-3">
                        <BarChart3 className="h-5 w-5 shrink-0" />
                        <span>
                          <span className="block text-[15px] font-extrabold leading-tight">
                            Sub-Admin Console
                          </span>
                          <span className="block text-[11.5px] text-red-100">
                            View assigned customer deposits, total sales &amp; commissions
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="h-5 w-5 shrink-0" />
                    </button>
                  )}
                  {onOpenAdmin && (
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-left transition hover:bg-white/10"
                    >
                      <span className="flex items-center gap-3">
                        <ShieldCheck className="h-5 w-5 shrink-0 text-amber-400" />
                        <span>
                          <span className="block text-[13.5px] font-bold">
                            Sub-Admin Controls &amp; Games
                          </span>
                          <span className="block text-[11px] text-slate-300">
                            Publish games, manage assigned users &amp; withdrawal limits
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-amber-400" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                    Admin Controls
                  </p>
                  {onOpenAdmin && (
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="flex w-full items-center justify-between rounded-xl bg-[#E41827] px-4 py-3.5 text-left text-white shadow-sm transition hover:bg-red-700"
                    >
                      <span className="flex items-center gap-3">
                        <ShieldCheck className="h-5 w-5 shrink-0" />
                        <span>
                          <span className="block text-[15px] font-extrabold leading-tight">
                            Owner Admin Console
                          </span>
                          <span className="block text-[11.5px] text-red-100">
                            View all sub-admin sales, promote sub-admins, deposits &amp; APIs
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="h-5 w-5 shrink-0" />
                    </button>
                  )}
                  {onOpenSubAdmin && (
                    <button
                      type="button"
                      onClick={onOpenSubAdmin}
                      className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-left transition hover:bg-white/10"
                    >
                      <span className="flex items-center gap-3">
                        <BarChart3 className="h-5 w-5 shrink-0 text-emerald-400" />
                        <span>
                          <span className="block text-[13.5px] font-bold">Sub-Admin Console</span>
                          <span className="block text-[11px] text-slate-300">
                            View referral links, tracked players &amp; commissions
                          </span>
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-emerald-400" />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {renderBrandFooter()}
        </>
      ) : (
        /* Sub-Section Detail Panel (Preserves Every Real Account Feature) */
        <div className="min-h-[420px] bg-white text-[#1F2937] dark:bg-[#121216] dark:text-neutral-100">
          <div className="flex h-13 items-center justify-between bg-[#1B1F26] px-3.5 text-white">
            <button
              type="button"
              onClick={() => {
                setSection('HUB');
                setError(null);
                setNotice(null);
              }}
              className="flex items-center gap-1 text-sm font-semibold hover:opacity-85"
            >
              <ArrowLeft className="h-4 w-4" />
              Me
            </button>
            <h2 className="text-[15px] font-bold">
              {section === 'PROFILE'
                ? 'Edit Profile'
                : section === 'VERIFY'
                  ? 'Verification & KYC'
                  : section === 'RESPONSIBLE'
                    ? 'Responsible Gambling'
                    : section === 'NOTIFICATIONS'
                      ? 'Notifications'
                      : section === 'SUPPORT'
                        ? 'Customer Service'
                        : 'Login History'}
            </h2>
            <span className="w-10" />
          </div>

          <div className="space-y-4 p-4">
            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {section === 'PROFILE' && (
              <form onSubmit={saveProfile} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Email Address
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user.email}
                    className="h-10 w-full rounded-lg border border-neutral-200 bg-neutral-100 px-3 text-sm text-neutral-500 dark:border-neutral-800 dark:bg-[#18181E]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 w-full rounded-lg bg-[#0D9737] px-5 text-xs font-semibold text-white hover:bg-[#0a7f2e]"
                >
                  Save Profile
                </button>
              </form>
            )}

            {section === 'VERIFY' && (
              <div className="space-y-4">
                <div className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
                  <div>
                    <h3 className="text-sm font-semibold">Email Verification</h3>
                    <p className="text-xs text-neutral-500">
                      Status: {user.emailVerified ? 'Verified' : 'Unverified'}
                    </p>
                    {!user.emailVerified && (
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          placeholder="6-digit code"
                          value={emailCode}
                          onChange={(e) => setEmailCode(e.target.value)}
                          className="h-9 flex-1 rounded-lg border border-neutral-300 px-3 font-mono text-xs dark:border-neutral-700 dark:bg-[#0A0A0C]"
                        />
                        <button
                          type="button"
                          onClick={() => void sendCode('EMAIL')}
                          className="h-9 rounded-lg border border-neutral-300 px-3 text-xs font-medium dark:border-neutral-700"
                        >
                          Send
                        </button>
                        <button
                          type="button"
                          onClick={() => void confirmVerification('EMAIL')}
                          className="h-9 rounded-lg bg-[#0D9737] px-3 text-xs font-semibold text-white"
                        >
                          Verify
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-neutral-200 pt-3 dark:border-neutral-800">
                    <h3 className="text-sm font-semibold">Phone Verification</h3>
                    <p className="text-xs text-neutral-500">
                      Status: {user.phoneVerified ? 'Verified' : 'Unverified'}
                    </p>
                    {!user.phoneVerified && (
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          placeholder="6-digit code"
                          value={phoneCode}
                          onChange={(e) => setPhoneCode(e.target.value)}
                          className="h-9 flex-1 rounded-lg border border-neutral-300 px-3 font-mono text-xs dark:border-neutral-700 dark:bg-[#0A0A0C]"
                        />
                        <button
                          type="button"
                          onClick={() => void sendCode('PHONE')}
                          className="h-9 rounded-lg border border-neutral-300 px-3 text-xs font-medium dark:border-neutral-700"
                        >
                          Send
                        </button>
                        <button
                          type="button"
                          onClick={() => void confirmVerification('PHONE')}
                          className="h-9 rounded-lg bg-[#0D9737] px-3 text-xs font-semibold text-white"
                        >
                          Verify
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <form
                  onSubmit={submitKyc}
                  className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800"
                >
                  <h3 className="text-sm font-semibold">Identity Verification (KYC)</h3>
                  <p className="text-xs text-neutral-500">
                    Status: <strong>{user.kycStatus}</strong>
                    {user.kycIdNumberMasked ? ` · ${user.kycIdType} (${user.kycIdNumberMasked})` : ''}
                  </p>
                  <select
                    value={kycIdType}
                    onChange={(e) => setKycIdType(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  >
                    <option>Ghana Card</option>
                    <option>Passport</option>
                    <option>Driver License</option>
                    <option>Voter ID</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Document number (stored masked)"
                    value={kycIdNumber}
                    onChange={(e) => setKycIdNumber(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-sm dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <button
                    type="submit"
                    className="h-10 w-full rounded-lg bg-[#E41827] px-4 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    Submit for Compliance Review
                  </button>
                </form>
              </div>
            )}

            {section === 'RESPONSIBLE' && (
              <form onSubmit={saveLimits} className="space-y-4">
                <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Personal limits enforced directly on the backend before accepting deposits or bets.
                </p>
                <div>
                  <label className="mb-1 block text-xs font-medium">Daily Deposit Limit (GHS)</label>
                  <input
                    type="number"
                    min={50}
                    max={100000}
                    value={depositLimit}
                    onChange={(e) => setDepositLimit(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 font-mono text-sm tabular-nums dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Daily Loss Limit (GHS)</label>
                  <input
                    type="number"
                    min={20}
                    max={100000}
                    value={lossLimit}
                    onChange={(e) => setLossLimit(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 font-mono text-sm tabular-nums dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Self-Exclusion Cool-Off</label>
                  <select
                    value={excludeDays}
                    onChange={(e) => setExcludeDays(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  >
                    <option value="0">No change</option>
                    <option value="7">Pause betting for 7 days</option>
                    <option value="30">Pause betting for 30 days</option>
                    <option value="180">Self-exclude for 6 months</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="h-10 w-full rounded-lg bg-[#0D9737] px-5 text-xs font-semibold text-white"
                >
                  Save Controls
                </button>
              </form>
            )}

            {section === 'NOTIFICATIONS' && (
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {notifications.length === 0 ? (
                  <p className="py-8 text-center text-xs text-neutral-500">No notifications yet.</p>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="flex items-start justify-between gap-4 py-3">
                      <div>
                        <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                          <span className="font-semibold text-[#E41827]">{n.category}</span>
                          <span>·</span>
                          <span>{new Date(n.createdAt).toLocaleString()}</span>
                        </div>
                        <h3 className="mt-0.5 text-sm font-semibold">{n.title}</h3>
                        <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                          {n.message}
                        </p>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => void markRead(n.id)}
                          className="shrink-0 text-xs font-semibold text-[#0D9737] hover:underline"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {section === 'SUPPORT' && (
              <div className="space-y-4">
                <form onSubmit={createTicket} className="space-y-3">
                  <input
                    type="text"
                    required
                    placeholder="Subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 px-3 text-sm dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <textarea
                    required
                    rows={4}
                    placeholder="Describe your question or transaction reference..."
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 p-3 text-sm dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                  <button
                    type="submit"
                    className="h-10 w-full rounded-lg bg-[#E41827] px-5 text-xs font-semibold text-white"
                  >
                    Submit Ticket
                  </button>
                </form>
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl border border-neutral-200 p-3 text-xs dark:border-neutral-800"
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>{t.subject}</span>
                      <span className="text-[#E41827]">{t.status}</span>
                    </div>
                    <p className="mt-1 text-neutral-600 dark:text-neutral-400">{t.message}</p>
                    {t.adminReply && (
                      <p className="mt-2 border-t border-neutral-200 pt-2 text-emerald-700 dark:border-neutral-800 dark:text-emerald-400">
                        Reply: {t.adminReply}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {section === 'SECURITY' && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[440px] text-left text-xs">
                  <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Time</th>
                      <th className="px-2 py-2 font-medium">IP</th>
                      <th className="px-2 py-2 font-medium">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {loginHistory.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums">
                          {new Date(h.createdAt).toLocaleString()}
                        </td>
                        <td className="px-2 py-2 font-mono">{h.ipAddress}</td>
                        <td className="px-2 py-2 font-semibold">
                          {h.success ? 'Success' : 'Failed'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* How To Play Modal */}
      {howToOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">How to Play on STRIKEBET</h3>
              <button
                type="button"
                onClick={() => setHowToOpen(false)}
                aria-label="Close guide"
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-neutral-600">
              <li>Create your 18+ account or sign in from the Me tab.</li>
              <li>Top up your GHS wallet via Deposit using Ghana Mobile Money.</li>
              <li>Browse Live or Upcoming matches and tap any odds button to add it to your Bet Slip.</li>
              <li>Enter your stake in the green Bet Slip drawer and confirm your selection.</li>
              <li>Track active slips and settled winnings anytime under Open Bets.</li>
            </ol>
            <button
              type="button"
              onClick={() => setHowToOpen(false)}
              className="mt-4 h-10 w-full rounded-lg bg-[#0D9737] text-xs font-semibold text-white hover:bg-[#0A812E]"
            >
              Got It
            </button>
          </div>
        </div>
      )}

      {/* Update App Modal */}
      {updateAppOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">STRIKEBET App Updates</h3>
              <button
                type="button"
                onClick={() => setUpdateAppOpen(false)}
                aria-label="Close update dialog"
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-neutral-600">
              You are running the latest STRIKEBET sportsbook web edition. Refresh now to ensure you
              have the newest odds markets and performance improvements.
            </p>
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => setUpdateAppOpen(false)}
                className="h-10 flex-1 rounded-lg border border-neutral-300 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-10 flex-1 rounded-lg bg-[#0D9737] text-xs font-semibold text-white hover:bg-[#0A812E]"
              >
                Refresh Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guest Customer Service Modal */}
      {guestSupportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">24/7 Customer Service</h3>
              <button
                type="button"
                onClick={() => setGuestSupportOpen(false)}
                aria-label="Close support dialog"
                className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-neutral-600">
              Our support team is available around the clock for deposits, withdrawals, bet
              settlements, and account verification. Sign in or create an account to open a live
              support ticket tied to your account.
            </p>
            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setGuestSupportOpen(false);
                  onRequireAuth();
                }}
                className="h-10 flex-1 rounded-lg bg-[#0D9737] text-xs font-semibold text-white hover:bg-[#0A812E]"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuestSupportOpen(false);
                  if (onOpenRegister) onOpenRegister();
                  else onRequireAuth();
                }}
                className="h-10 flex-1 rounded-lg bg-[#E50920] text-xs font-semibold text-white hover:bg-[#C8081C]"
              >
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
