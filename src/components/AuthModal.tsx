import { useEffect, useState, type FormEvent } from 'react';
import { X, ShieldCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import { signInWithGoogle } from '../lib/firebase';
import type { UserProfile, Wallet } from '../types';

interface AuthModalProps {
  open: boolean;
  initialTab?: 'LOGIN' | 'REGISTER' | 'RESET' | 'CLAIM_ADMIN';
  initialReferralCode?: string;
  onClose: () => void;
  onSuccess: (user: UserProfile, wallet: Wallet) => void;
}

export function AuthModal({
  open,
  initialTab = 'LOGIN',
  initialReferralCode = '',
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [tab, setTab] = useState<'LOGIN' | 'REGISTER' | 'RESET' | 'CLAIM_ADMIN'>(initialTab);
  const [adminClaimAvailable, setAdminClaimAvailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+233 ');
  const [password, setPassword] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('1995-05-15');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
    setNotice(null);
    setReferralCode(initialReferralCode);
    apiFetch<{ adminClaimAvailable: boolean }>('/api/auth/setup-status')
      .then((res) => setAdminClaimAvailable(res.adminClaimAvailable))
      .catch(() => setAdminClaimAvailable(false));
  }, [open, initialTab, initialReferralCode]);

  if (!open) return null;

  async function handleGoogleSignIn() {
    setLoading(true);
    setError(null);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/firebase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ referralCode }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token: string;
        user: UserProfile;
        wallet: Wallet;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Google sign-in verification failed.');
      }
      setAuthToken(data.token);
      onSuccess(data.user, data.wallet);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; wallet: Wallet }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        }
      );
      setAuthToken(res.token);
      onSuccess(res.user, res.wallet);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        token: string;
        user: UserProfile;
        wallet: Wallet;
        sandboxVerificationHint?: { emailCode: string; phoneCode: string; note: string };
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, phone, password, dateOfBirth, referralCode }),
      });
      setAuthToken(res.token);
      if (res.sandboxVerificationHint) {
        setNotice(
          `Account created (${res.user.accountId}). Sandbox codes — Email: ${res.sandboxVerificationHint.emailCode} · Phone: ${res.sandboxVerificationHint.phoneCode}`
        );
      }
      onSuccess(res.user, res.wallet);
      if (!res.sandboxVerificationHint) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimAdmin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; wallet: Wallet }>(
        '/api/auth/claim-admin',
        {
          method: 'POST',
          body: JSON.stringify({ fullName: fullName || 'Platform Administrator', email, password }),
        }
      );
      setAuthToken(res.token);
      onSuccess(res.user, res.wallet);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim admin account.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestReset(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: string; sandboxResetCode?: string }>(
        '/api/auth/request-password-reset',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        }
      );
      setNotice(res.message);
      setResetRequested(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, code: resetCode, newPassword }),
      });
      setNotice(res.message);
      setTab('LOGIN');
      setResetRequested(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="STRIKEBET Account Access"
        className="w-full max-w-md overflow-hidden rounded-xl border border-neutral-200 bg-white text-neutral-900 shadow-2xl dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-100"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide">STRIKEBET Account</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              18+ only · Secure session &amp; age-verified access
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex border-b border-neutral-200 px-6 pt-3 text-sm font-medium dark:border-neutral-800">
          {(
            [
              ['LOGIN', 'Sign In'],
              ['REGISTER', 'Register'],
              ['RESET', 'Reset'],
              ...(adminClaimAvailable ? [['CLAIM_ADMIN', 'Admin Setup'] as const] : []),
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
              className={`mr-5 border-b-2 pb-3 whitespace-nowrap shrink-0 transition-colors ${
                tab === id
                  ? 'border-red-600 text-red-600 dark:text-red-500'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="mb-4 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
              {tab === 'REGISTER' && (
                <button
                  type="button"
                  onClick={onClose}
                  className="font-semibold text-emerald-800 underline dark:text-emerald-300"
                >
                  Continue to Sportsbook
                </button>
              )}
            </div>
          )}

          {tab === 'LOGIN' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogleSignIn()}
                className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-neutral-300 bg-white text-sm font-semibold text-neutral-900 transition-colors hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-700 dark:bg-[#191920] dark:text-white dark:hover:bg-[#22222B]"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.5c-.2 1.2-1.4 3.6-5.5 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.1 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.6 0 9.4-3.9 9.4-9.5 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                Continue with Google
              </button>
              <div className="flex items-center gap-3 text-[11px] text-neutral-400">
                <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
                <span>or email &amp; password</span>
                <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="h-11 w-full rounded-lg bg-red-600 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
              {adminClaimAvailable && (
                <button
                  type="button"
                  onClick={() => setTab('CLAIM_ADMIN')}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-neutral-200 py-2.5 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
                >
                  <ShieldCheck className="h-4 w-4 text-red-500" />
                  First-time setup: claim administrator account
                </button>
              )}
            </form>
          )}

          {tab === 'REGISTER' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Kwame Mensah"
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Phone (Ghana)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+233 24 000 0000"
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Date of Birth (18+)
                  </label>
                  <input
                    type="date"
                    required
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    Referral Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    placeholder="SB-XXXXXX"
                    className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="h-11 w-full rounded-lg bg-red-600 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                {loading ? 'Creating account...' : 'Create STRIKEBET Account'}
              </button>
            </form>
          )}

          {tab === 'RESET' && (
            <form
              onSubmit={resetRequested ? handleConfirmReset : handleRequestReset}
              className="space-y-4"
            >
              <div>
                <label className="mb-1.5 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Account Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              {resetRequested && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                      6-Digit Reset Code
                    </label>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                      New Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                    />
                  </div>
                </>
              )}
              <button
                type="submit"
                disabled={loading}
                className="h-11 w-full rounded-lg bg-red-600 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                {loading
                  ? 'Processing...'
                  : resetRequested
                    ? 'Update Password'
                    : 'Request Reset Code'}
              </button>
            </form>
          )}

          {tab === 'CLAIM_ADMIN' && (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                No administrator has been configured yet. Create the primary STRIKEBET admin
                account below. This one-time setup locks permanently once submitted.
              </p>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Admin Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Main Administrator"
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Admin Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@yourdomain.com"
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  Strong Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-sm outline-none focus:border-red-600 dark:border-neutral-700 dark:bg-[#0A0A0C]"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="h-11 w-full rounded-lg bg-red-600 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                {loading ? 'Initializing...' : 'Claim Administrator Access'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
