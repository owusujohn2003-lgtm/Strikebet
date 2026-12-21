import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  Gift,
  Headphones,
  HelpCircle,
  LogOut,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Ticket,
  UserCog,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import type { AppView, NotificationItem, UserProfile, Wallet } from '../types';

interface AccountViewProps {
  user: UserProfile | null;
  wallet: Wallet | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onRequireAuth: () => void;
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
  onUserUpdated,
  onLogout,
  onOpenAdmin,
  onOpenSubAdmin,
  onNavigate,
}: AccountViewProps) {
  const [section, setSection] = useState<AccountSection>('HUB');
  const [hideBalance, setHideBalance] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);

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

  useEffect(() => {
    if (!user) return;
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
  }, [user]);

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

  if (!user) {
    return (
      <div className="mx-auto max-w-xl overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#1A1E24]">
        <div className="bg-gradient-to-br from-[#2B261C] via-[#1C2026] to-[#13161B] p-6 text-white">
          <h1 className="font-display text-3xl font-bold tracking-wide">Welcome to STRIKEBET</h1>
          <p className="mt-1.5 text-xs text-neutral-300">
            Sign in or create an 18+ account to manage your GHS wallet, bets, verification, and loyalty rewards.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onRequireAuth}
              className="h-11 rounded-[4px] bg-[#0D9737] px-6 text-sm font-bold text-white hover:bg-[#0a7f2e]"
            >
              Sign In / Register
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="flex h-11 items-center gap-2 rounded-[4px] border border-[#1A9E47] px-4 text-xs font-semibold text-[#12C457]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            </button>
          </div>
        </div>
      </div>
    );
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

  return (
    <div className="-mx-4 -mt-5 max-w-xl overflow-hidden bg-white shadow-sm sm:mx-auto lg:mt-0 lg:rounded-xl lg:border lg:border-neutral-200 dark:lg:border-neutral-800">
      {section === 'HUB' ? (
        <>
          {/* Reference-Matched Dark Profile Hero */}
          <section className="relative overflow-hidden bg-[#1B1F26] px-4 pb-5 pt-5 text-white">
            {/* Warm gold radial glow & subtle watermarked hexagon */}
            <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-[#CA9A04]/25 blur-2xl" />
            <div className="pointer-events-none absolute right-2 top-3 select-none font-display text-[92px] font-black leading-none text-[#CA9A04]/15">
              {tierRoman}
            </div>

            {/* Top Profile Row */}
            <div className="relative flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[conic-gradient(from_180deg,#0EA5E9,#10B981,#FACC15,#2563EB,#0EA5E9)] p-[2px] shadow-md">
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-black/25 text-sm font-black tracking-wide text-white backdrop-blur-[1px]">
                    {user.fullName.slice(0, 2).toUpperCase()}
                  </div>
                </div>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setSection('PROFILE')}
                    className="flex items-center gap-1 text-left"
                  >
                    <span className="truncate text-[16px] font-extrabold uppercase tracking-wide text-white">
                      {user.fullName}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300" />
                  </button>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-300">
                    <span>Loyalty Tier:</span>
                    <span className="inline-flex h-5 items-center justify-center rounded bg-[#8C7029]/60 px-1.5 font-mono text-[10px] font-bold text-[#FDE68A] ring-1 ring-[#CA9A04]/60">
                      {tierRoman}
                    </span>
                    <span className="truncate text-neutral-400">· ID {user.accountId}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSection('PROFILE')}
                aria-label="Account settings"
                className="shrink-0 rounded-full p-1.5 text-white hover:bg-white/10"
              >
                <Settings className="h-5 w-5" />
              </button>
            </div>

            {/* Subtle Tier Progress Bar */}
            <div className="relative mt-3 h-1 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-[#CA9A04] transition-all"
                style={{ width: `${Math.max(8, tierProgress)}%` }}
              />
            </div>

            {/* Total Balance Row */}
            <div className="relative mt-4 flex items-center justify-between">
              <span className="text-[13px] font-medium text-neutral-200">Total Balance</span>
              <button
                type="button"
                onClick={() => setHideBalance((prev) => !prev)}
                className="flex items-center gap-2"
              >
                <span className="font-sans text-[20px] font-extrabold tracking-tight tabular-nums text-white">
                  {hideBalance ? 'GHS ••••' : formatGhs(wallet?.availableBalance ?? 0)}
                </span>
                {hideBalance ? (
                  <EyeOff className="h-4 w-4 text-neutral-300" />
                ) : (
                  <Eye className="h-4 w-4 text-neutral-300" />
                )}
              </button>
            </div>

            {/* Deposit & Withdraw Side-by-Side Buttons */}
            <div className="relative mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onNavigate?.('DEPOSIT')}
                className="flex h-11 items-center justify-center gap-2 rounded-[4px] bg-[#0D9737] text-[14px] font-bold text-white transition hover:bg-[#0a7f2e]"
              >
                <WalletIcon className="h-4 w-4" />
                Deposit
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('WITHDRAW')}
                className="flex h-11 items-center justify-center gap-2 rounded-[4px] border border-[#1FA84D] bg-transparent text-[14px] font-bold text-[#12C457] transition hover:bg-[#0D9737]/15"
              >
                <ArrowLeftRight className="h-4 w-4" />
                Withdraw
              </button>
            </div>

            {/* Loyalty Rewards Banner */}
            <button
              type="button"
              onClick={() => onNavigate?.('PROMOTIONS')}
              className="relative mt-4 flex h-12 w-full items-center justify-between overflow-hidden rounded-lg bg-gradient-to-r from-[#2D2F3B] via-[#3B3A4D] to-[#2B303A] px-3.5 text-left ring-1 ring-white/10"
            >
              <span className="font-sans text-[14px] font-black italic text-white">
                STRIKEBET Loyalty
              </span>
              <span className="flex items-center gap-1 text-[12px] font-bold text-[#12C457]">
                Earn Rewards
                <ChevronRight className="h-4 w-4 text-white" />
              </span>
            </button>

            {/* 3-Column Dark Quick Action Card */}
            <div className="relative mt-4 grid grid-cols-3 divide-x divide-neutral-600/60 rounded-lg bg-[#2C313A] py-3.5 text-center shadow-inner">
              <button
                type="button"
                onClick={() => onNavigate?.('MY_BETS')}
                className="flex flex-col items-center justify-center gap-1.5 px-2 hover:opacity-90"
              >
                <Ticket className="h-5 w-5 text-white" />
                <span className="text-[11px] font-medium leading-tight text-neutral-200">
                  Sports Bet History
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('DEPOSIT')}
                className="flex flex-col items-center justify-center gap-1.5 px-2 hover:opacity-90"
              >
                <ArrowLeftRight className="h-5 w-5 text-white" />
                <span className="text-[11px] font-medium leading-tight text-neutral-200">
                  Transaction Records
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('PROMOTIONS')}
                className="flex flex-col items-center justify-center gap-1.5 px-2 hover:opacity-90"
              >
                <Gift className="h-5 w-5 text-white" />
                <span className="text-[11px] font-medium leading-tight text-neutral-200">
                  Promotions &amp; Gifts
                </span>
              </button>
            </div>
          </section>

          {/* Clean White List Rows Matching Reference */}
          <div className="divide-y divide-neutral-200 bg-white text-[#1F2937]">
            {[
              {
                icon: UserCog,
                label: 'Profile & KYC Verification',
                badge: user.kycStatus === 'VERIFIED' ? undefined : 'VERIFY',
                badgeStyle: 'bg-[#E41827] text-white',
                onClick: () => setSection('VERIFY'),
              },
              {
                icon: ShieldCheck,
                label: 'Responsible Gambling',
                rightText: 'Limits',
                onClick: () => setSection('RESPONSIBLE'),
              },
              {
                icon: Headphones,
                label: 'Customer Service',
                rightText: 'Online 24/7',
                onClick: () => setSection('SUPPORT'),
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
                icon: HelpCircle,
                label: 'How to play',
                onClick: () => setHowToOpen(true),
              },
              {
                icon: theme === 'dark' ? Sun : Moon,
                label: 'Appearance',
                rightText: theme === 'dark' ? 'Dark Mode' : 'Light Mode',
                onClick: onToggleTheme,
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
            ].map((row) => {
              const Icon = row.icon;
              return (
                <button
                  key={row.label}
                  type="button"
                  onClick={row.onClick}
                  className="flex h-13 w-full items-center justify-between px-4 text-left transition hover:bg-neutral-50"
                >
                  <span className="flex items-center gap-3.5">
                    <Icon
                      className={`h-5 w-5 ${row.danger ? 'text-[#E41827]' : 'text-[#1F2937]'}`}
                      strokeWidth={1.8}
                    />
                    <span
                      className={`text-[14.5px] font-semibold ${
                        row.danger ? 'text-[#E41827]' : 'text-[#1F2937]'
                      }`}
                    >
                      {row.label}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {row.badge && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.badgeStyle}`}
                      >
                        {row.badge}
                      </span>
                    )}
                    {row.rightText && (
                      <span className="text-[12.5px] font-medium text-[#9CA3AF]">
                        {row.rightText}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[#9CA3AF]" />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Admin Controls positioned at the bottom of the Profile screen */}
          {canOpenAdmin && (onOpenAdmin || onOpenSubAdmin) && (
            <div className="border-t-8 border-[#F3F4F6] bg-[#0F172A] text-white dark:border-[#0A0A0C]">
              <p className="px-4 pb-1 pt-3 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                Admin Controls
              </p>
              {onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="flex w-full items-center justify-between border-b border-white/10 px-4 py-3.5 text-left transition hover:bg-slate-800"
                >
                  <span className="flex items-center gap-3">
                    <ShieldCheck className="h-5 w-5 text-[#CA9A04]" />
                    <span>
                      <span className="block text-[14px] font-bold">
                        {user.role === 'ADMIN' ||
                        user.email.toLowerCase() === 'nextwinservice@gmail.com'
                          ? 'Owner Admin Console'
                          : 'Sub-Admin Console'}
                      </span>
                      <span className="block text-[11px] text-slate-300">
                        Manage network sales, referrals, Markup Pay, APIs &amp; sub-admins
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#CA9A04]" />
                </button>
              )}
              {onOpenSubAdmin && (
                <button
                  type="button"
                  onClick={onOpenSubAdmin}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-slate-800"
                >
                  <span className="flex items-center gap-3">
                    <UserCog className="h-5 w-5 text-[#12C457]" />
                    <span>
                      <span className="block text-[14px] font-bold">Referral Console</span>
                      <span className="block text-[11px] text-slate-300">
                        View referral links, tracked players &amp; commissions
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#12C457]" />
                </button>
              )}
            </div>
          )}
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
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-neutral-600">
              <li>Top up your GHS wallet via Deposit using Markup Pay Mobile Money.</li>
              <li>Browse Hot Matches or Live games and tap any odds button to add it to your Bet Slip.</li>
              <li>Enter your stake in the green Bet Slip drawer and confirm your selection.</li>
              <li>Track active slips and settled winnings anytime under Open Bets.</li>
            </ol>
            <button
              type="button"
              onClick={() => setHowToOpen(false)}
              className="mt-4 h-9 w-full rounded-lg bg-[#0D9737] text-xs font-semibold text-white"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
