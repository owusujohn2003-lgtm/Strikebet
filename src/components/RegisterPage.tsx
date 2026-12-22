import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Tag,
  User,
  X,
} from 'lucide-react';
import stadiumBackdrop from '../assets/images/strikebet_stadium_night_1797898394615.jpg';
import { apiFetch, setAuthToken } from '../lib/api';
import type { UserProfile, Wallet } from '../types';

interface RegisterPageProps {
  initialReferralCode?: string;
  onSuccess: (user: UserProfile, wallet: Wallet) => void;
  onSignIn: () => void;
  onBackToSportsbook: () => void;
}

interface CountryOption {
  code: string;
  name: string;
  dialCode: string;
  placeholder: string;
}

const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'GH', name: 'Ghana', dialCode: '+233', placeholder: '24 123 4567' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', placeholder: '803 123 4567' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', placeholder: '712 345 678' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', placeholder: '82 123 4567' },
  { code: 'CI', name: "Côte d'Ivoire", dialCode: '+225', placeholder: '07 12 34 56 78' },
  { code: 'CM', name: 'Cameroon', dialCode: '+237', placeholder: '6 71 23 45 67' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', placeholder: '7700 900123' },
  { code: 'US', name: 'United States', dialCode: '+1', placeholder: '555 234 5678' },
  { code: 'DE', name: 'Germany', dialCode: '+49', placeholder: '151 23456789' },
  { code: 'CA', name: 'Canada', dialCode: '+1', placeholder: '416 555 0199' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function getMaxAdultBirthDate(): string {
  const now = new Date();
  now.setFullYear(now.getFullYear() - 18);
  return now.toISOString().slice(0, 10);
}

function calculateAgeFromIso(dobIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobIso)) return null;
  const parsed = new Date(`${dobIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - parsed.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age;
}

function evaluatePasswordStrength(password: string) {
  const checks = {
    length: password.length >= 8,
    hasLetter: /[A-Za-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasUpperAndSpecial: /[A-Z]/.test(password) && /[^A-Za-z0-9]/.test(password),
  };

  let score = 0;
  if (checks.length) score += 1;
  if (checks.hasLetter) score += 1;
  if (checks.hasNumber) score += 1;
  if (checks.hasUpperAndSpecial || password.length >= 12) score += 1;

  if (!password) {
    return { score: 0, label: '', barClass: 'bg-neutral-200', textClass: 'text-neutral-500', checks };
  }
  if (score <= 1) {
    return { score: 1, label: 'Weak password', barClass: 'bg-[#E50920]', textClass: 'text-[#E50920]', checks };
  }
  if (score === 2) {
    return { score: 2, label: 'Fair password', barClass: 'bg-amber-500', textClass: 'text-amber-700', checks };
  }
  if (score === 3) {
    return { score: 3, label: 'Good password', barClass: 'bg-emerald-500', textClass: 'text-emerald-700', checks };
  }
  return { score: 4, label: 'Strong password', barClass: 'bg-emerald-600', textClass: 'text-emerald-700', checks };
}

function StrikeLightningLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const iconDim = size === 'lg' ? 40 : size === 'sm' ? 28 : 34;
  const textSize =
    size === 'lg'
      ? 'text-[30px]'
      : size === 'sm'
        ? 'text-[22px]'
        : 'text-[26px]';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 36 36"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_4px_14px_rgba(229,9,32,0.45)]"
      >
        <rect width="36" height="36" rx="9" fill="#E50920" />
        <path
          d="M20.6 5.2L9.8 19.8H17.4L15.4 30.8L26.2 16.2H18.6L20.6 5.2Z"
          fill="#FFFFFF"
        />
      </svg>
      <span
        className={`font-display ${textSize} font-black italic tracking-wider text-white`}
      >
        STRIKEBET
      </span>
    </span>
  );
}

interface FieldErrors {
  fullName?: string;
  email?: string;
  phone?: string;
  dateOfBirth?: string;
  password?: string;
  confirmPassword?: string;
  terms?: string;
}

export function RegisterPage({
  initialReferralCode = '',
  onSuccess,
  onSignIn,
  onBackToSportsbook,
}: RegisterPageProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('GH');
  const [phoneLocal, setPhoneLocal] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [showReferralInput, setShowReferralInput] = useState(Boolean(initialReferralCode));
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [honeypot, setHoneypot] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [legalDialog, setLegalDialog] = useState<'TERMS' | 'PRIVACY' | null>(null);

  const [createdResult, setCreatedResult] = useState<{
    user: UserProfile;
    wallet: Wallet;
    sandboxVerificationHint?: { emailCode: string; phoneCode: string; note: string };
  } | null>(null);

  const selectedCountry = useMemo(
    () => COUNTRY_OPTIONS.find((c) => c.code === countryCode) ?? COUNTRY_OPTIONS[0],
    [countryCode]
  );

  const passwordStrength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const maxAdultDob = useMemo(() => getMaxAdultBirthDate(), []);

  useEffect(() => {
    if (initialReferralCode) {
      setReferralCode(initialReferralCode.toUpperCase());
      setShowReferralInput(true);
    }
  }, [initialReferralCode]);

  useEffect(() => {
    if (!createdResult) return;
    // Automatically redirect shortly after displaying account confirmation
    const delayMs = createdResult.sandboxVerificationHint ? 3200 : 1600;
    const timer = window.setTimeout(() => {
      onSuccess(createdResult.user, createdResult.wallet);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [createdResult, onSuccess]);

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function formatFullPhone(): string {
    const digitsOnly = phoneLocal.replace(/[^\d]/g, '');
    // Strip a single leading local zero (e.g., Ghana 024... -> 24...)
    const normalizedLocal = digitsOnly.replace(/^0+/, '');
    if (!normalizedLocal) return '';
    return `${selectedCountry.dialCode} ${normalizedLocal}`;
  }

  function validateForm(): FieldErrors {
    const errors: FieldErrors = {};
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const localDigits = phoneLocal.replace(/[^\d]/g, '').replace(/^0+/, '');

    if (trimmedName.length < 2) {
      errors.fullName = 'Enter your full legal name (at least 2 characters).';
    } else if (trimmedName.length > 100) {
      errors.fullName = 'Full name must be 100 characters or fewer.';
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address (e.g. kwame@example.com).';
    }

    if (localDigits.length < 7 || localDigits.length > 12) {
      errors.phone = `Enter a valid ${selectedCountry.name} phone number (7–12 digits).`;
    }

    if (!dateOfBirth) {
      errors.dateOfBirth = 'Date of birth is required to confirm you are 18+.';
    } else {
      const age = calculateAgeFromIso(dateOfBirth);
      if (age === null || age < 18) {
        errors.dateOfBirth = 'You must be at least 18 years old to create a STRIKEBET account.';
      } else if (age > 120) {
        errors.dateOfBirth = 'Please enter a valid date of birth.';
      }
    }

    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      errors.password = 'Include at least one letter and one number for account security.';
    } else if (password.length > 128) {
      errors.password = 'Password must be 128 characters or fewer.';
    }

    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (confirmPassword !== password) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    if (!termsAccepted) {
      errors.terms = 'You must agree to the Terms and Conditions and Privacy Policy.';
    }

    return errors;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const errors = validateForm();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('Please review the highlighted fields before creating your account.');
      return;
    }

    setLoading(true);
    try {
      const formattedPhone = formatFullPhone();
      const res = await apiFetch<{
        token: string;
        user: UserProfile;
        wallet: Wallet;
        sandboxVerificationHint?: { emailCode: string; phoneCode: string; note: string };
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: formattedPhone,
          countryCode: selectedCountry.code,
          dateOfBirth,
          password,
          confirmPassword,
          termsAccepted: true,
          referralCode: referralCode.trim().toUpperCase(),
          website: honeypot,
        }),
      });

      setAuthToken(res.token);
      setCreatedResult({
        user: res.user,
        wallet: res.wallet,
        sandboxVerificationHint: res.sandboxVerificationHint,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to create your account right now.';
      setFormError(message);
      if (message.toLowerCase().includes('email')) {
        setFieldErrors((prev) => ({ ...prev, email: message }));
      } else if (message.toLowerCase().includes('phone')) {
        setFieldErrors((prev) => ({ ...prev, phone: message }));
      } else if (message.toLowerCase().includes('18') || message.toLowerCase().includes('birth')) {
        setFieldErrors((prev) => ({ ...prev, dateOfBirth: message }));
      }
    } finally {
      setLoading(false);
    }
  }

  const inputBaseClass =
    'h-12 w-full rounded-xl border bg-[#F5F5F5] text-[15px] text-[#101010] placeholder-[#737373] outline-none transition-all duration-150 focus:bg-white focus:border-[#E50920] focus:ring-4 focus:ring-[#E50920]/12';

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#101010] text-white">
      {/* Subtle crimson stadium ambient gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -left-24 -top-24 h-[460px] w-[460px] rounded-full bg-[#E50920]/20 blur-[130px]" />
        <div className="absolute -bottom-32 right-0 h-[420px] w-[420px] rounded-full bg-[#E50920]/14 blur-[140px]" />
      </div>

      <div className="relative z-10 grid min-h-screen grid-cols-1 items-stretch lg:grid-cols-12">
        {/* Desktop Left Editorial Football Showcase */}
        <aside className="relative hidden overflow-hidden border-r border-white/10 lg:col-span-5 lg:flex lg:flex-col lg:justify-between">
          {!backdropFailed ? (
            <img
              src={stadiumBackdrop}
              alt="Floodlit international football stadium at night"
              referrerPolicy="no-referrer"
              onError={() => setBackdropFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-[#1C0609] via-[#101010] to-[#080808]"
            />
          )}

          {/* Measured dark-to-crimson editorial scrim for WCAG AA contrast */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#101010] via-[#101010]/78 to-[#101010]/55"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-[#E50920]/25 via-transparent to-transparent"
          />

          {/* Top brand header on showcase */}
          <div className="relative z-10 flex items-center justify-between p-10">
            <button
              type="button"
              onClick={onBackToSportsbook}
              className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#E50920]"
            >
              <StrikeLightningLogo size="lg" />
            </button>
          </div>

          {/* Center-bottom athletic editorial narrative */}
          <div className="relative z-10 space-y-8 p-10 pb-12">
            <div className="space-y-4">
              <p className="text-xs font-semibold tracking-[0.18em] text-[#F5F5F5]/80 uppercase">
                International Sportsbook
              </p>
              <h2 className="font-display text-5xl font-black leading-[0.98] tracking-tight text-white [text-wrap:balance]">
                Matchday starts the second you join.
              </h2>
              <p className="max-w-md text-[15px] leading-relaxed text-[#F5F5F5]/80">
                Built for speed, sharp football markets, and seamless Ghana Cedi deposits from kickoff to full time.
              </p>
            </div>

            <div className="divide-y divide-white/12 border-t border-white/12 pt-2">
              <div className="py-4">
                <p className="text-sm font-semibold text-white">Live &amp; Pre-Match Football</p>
                <p className="mt-1 text-xs leading-relaxed text-[#F5F5F5]/70">
                  Premier League, Champions League, La Liga, and Ghana Premier League markets priced in real time.
                </p>
              </div>
              <div className="py-4">
                <p className="text-sm font-semibold text-white">Ghana (+233) Ready Wallet</p>
                <p className="mt-1 text-xs leading-relaxed text-[#F5F5F5]/70">
                  Instant GHS account setup with Mobile Money deposits, withdrawals, and full transaction ledger.
                </p>
              </div>
              <div className="pt-4">
                <p className="text-sm font-semibold text-white">Protected Account Access</p>
                <p className="mt-1 text-xs leading-relaxed text-[#F5F5F5]/70">
                  Encrypted password storage, 18+ age verification, and personal deposit limits from day one.
                </p>
              </div>
            </div>
          </div>
        </aside>

        {/* Right Registration Column (Full-width mobile-first + centered desktop card) */}
        <main className="relative flex flex-col justify-between px-4 py-5 sm:px-6 sm:py-8 lg:col-span-7 lg:px-12 lg:py-8">
          {/* Compact Top Action Row */}
          <div className="mx-auto flex w-full max-w-[540px] items-center justify-between gap-4 pb-5 lg:pb-6">
            <button
              type="button"
              onClick={onBackToSportsbook}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-2 text-sm font-medium text-[#F5F5F5]/85 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50920]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="whitespace-nowrap">Sportsbook</span>
            </button>

            <div className="lg:hidden">
              <StrikeLightningLogo size="sm" />
            </div>

            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-white transition-colors hover:text-[#E50920] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50920] whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          </div>

          {/* Centered Registration Card */}
          <div className="mx-auto my-auto w-full max-w-[540px]">
            {/* Mobile Compact Football Pitch Accent Strip */}
            <div className="mb-5 text-center lg:hidden">
              <p className="text-xs font-medium tracking-[0.14em] text-[#F5F5F5]/70 uppercase">
                18+ Sportsbook Registration
              </p>
            </div>

            <section
              aria-labelledby="register-heading"
              className="overflow-hidden rounded-2xl bg-white text-[#101010] shadow-[0_24px_70px_rgba(0,0,0,0.55)]"
            >
              {/* Crimson top razor accent */}
              <div className="h-1.5 w-full bg-gradient-to-r from-[#E50920] via-[#FF2E43] to-[#B00617]" />

              <div className="p-6 sm:p-8 lg:p-9">
                {createdResult ? (
                  /* Success Confirmation State */
                  <div className="py-4 text-center">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
                      <CheckCircle2 className="h-9 w-9" />
                    </div>
                    <h1 className="font-display text-3xl font-black tracking-wide text-[#101010]">
                      WELCOME TO STRIKEBET
                    </h1>
                    <p className="mt-2 text-sm text-neutral-600">
                      Your account has been created, <span className="font-semibold text-[#101010]">{createdResult.user.fullName}</span>.
                    </p>

                    <div className="mt-6 rounded-xl bg-[#F5F5F5] p-4 text-left">
                      <div className="flex items-center justify-between text-xs text-neutral-500">
                        <span>Account ID</span>
                        <span className="font-mono font-bold text-[#101010] tabular-nums">
                          {createdResult.user.accountId}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between border-t border-neutral-200 pt-2 text-xs text-neutral-500">
                        <span>Registered Email</span>
                        <span className="truncate pl-4 font-medium text-[#101010]">
                          {createdResult.user.email}
                        </span>
                      </div>
                      {createdResult.sandboxVerificationHint && (
                        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          <p className="font-semibold">Verification Codes (Preview Mode)</p>
                          <p className="mt-1 font-mono tabular-nums">
                            Email: {createdResult.sandboxVerificationHint.emailCode} · Phone:{' '}
                            {createdResult.sandboxVerificationHint.phoneCode}
                          </p>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onSuccess(createdResult.user, createdResult.wallet)}
                      className="mt-6 inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#E50920] px-6 text-sm font-bold tracking-wider text-white shadow-[0_10px_28px_rgba(229,9,32,0.32)] transition-all duration-150 hover:bg-[#C9071C] active:scale-[0.99]"
                    >
                      Continue to Dashboard
                    </button>
                    <p className="mt-3 text-xs text-neutral-500">
                      Redirecting you automatically...
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Heading Block */}
                    <div className="mb-7">
                      <div className="mb-3 hidden items-center gap-2 lg:inline-flex">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#E50920]">
                          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              d="M13.5 2.5L5.5 13.5H11.5L10.2 21.5L18.5 10.5H12.5L13.5 2.5Z"
                              fill="#FFFFFF"
                            />
                          </svg>
                        </span>
                        <span className="text-xs font-bold tracking-[0.14em] text-[#E50920] uppercase">
                          STRIKEBET Account
                        </span>
                      </div>
                      <h1
                        id="register-heading"
                        className="font-display text-[34px] font-black leading-none tracking-wide text-[#101010] sm:text-[38px]"
                      >
                        CREATE YOUR ACCOUNT
                      </h1>
                      <p className="mt-2 text-sm leading-relaxed text-neutral-600">
                        Join STRIKEBET and experience a better way to enjoy sports.
                      </p>
                    </div>

                    {formError && (
                      <div
                        role="alert"
                        className="mb-5 flex items-start gap-3 rounded-xl border border-[#E50920]/25 bg-[#E50920]/6 px-4 py-3.5 text-[13px] font-medium text-[#A80617]"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E50920]" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <form onSubmit={handleSubmit} noValidate className="space-y-4">
                      {/* Hidden bot honeypot */}
                      <div className="hidden" aria-hidden="true">
                        <label htmlFor="sb-website">Website</label>
                        <input
                          id="sb-website"
                          type="text"
                          name="website"
                          tabIndex={-1}
                          autoComplete="off"
                          value={honeypot}
                          onChange={(e) => setHoneypot(e.target.value)}
                        />
                      </div>

                      {/* Full Name */}
                      <div>
                        <label
                          htmlFor="reg-fullname"
                          className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                        >
                          Full Name
                        </label>
                        <div className="relative">
                          <User
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                          />
                          <input
                            id="reg-fullname"
                            type="text"
                            autoComplete="name"
                            required
                            value={fullName}
                            onChange={(e) => {
                              setFullName(e.target.value);
                              clearFieldError('fullName');
                            }}
                            placeholder="Kwame Mensah"
                            aria-invalid={Boolean(fieldErrors.fullName)}
                            className={`${inputBaseClass} pl-11 pr-4 ${
                              fieldErrors.fullName
                                ? 'border-[#E50920] bg-red-50/40'
                                : 'border-neutral-200'
                            }`}
                          />
                        </div>
                        {fieldErrors.fullName && (
                          <p className="mt-1.5 text-xs font-medium text-[#E50920]">
                            {fieldErrors.fullName}
                          </p>
                        )}
                      </div>

                      {/* Email Address */}
                      <div>
                        <label
                          htmlFor="reg-email"
                          className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                        >
                          Email Address
                        </label>
                        <div className="relative">
                          <Mail
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                          />
                          <input
                            id="reg-email"
                            type="email"
                            autoComplete="email"
                            inputMode="email"
                            required
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              clearFieldError('email');
                            }}
                            placeholder="kwame.mensah@example.com"
                            aria-invalid={Boolean(fieldErrors.email)}
                            className={`${inputBaseClass} pl-11 pr-4 ${
                              fieldErrors.email
                                ? 'border-[#E50920] bg-red-50/40'
                                : 'border-neutral-200'
                            }`}
                          />
                        </div>
                        {fieldErrors.email && (
                          <p className="mt-1.5 text-xs font-medium text-[#E50920]">
                            {fieldErrors.email}
                          </p>
                        )}
                      </div>

                      {/* Country & Phone Number */}
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                        <div className="sm:col-span-5">
                          <label
                            htmlFor="reg-country"
                            className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                          >
                            Country
                          </label>
                          <div className="relative">
                            <Globe
                              aria-hidden="true"
                              className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                            />
                            <select
                              id="reg-country"
                              value={countryCode}
                              onChange={(e) => {
                                setCountryCode(e.target.value);
                                clearFieldError('phone');
                              }}
                              className={`${inputBaseClass} appearance-none pl-10 pr-9 border-neutral-200 font-medium`}
                            >
                              {COUNTRY_OPTIONS.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.name} ({c.dialCode})
                                </option>
                              ))}
                            </select>
                            <ChevronDown
                              aria-hidden="true"
                              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
                            />
                          </div>
                        </div>

                        <div className="sm:col-span-7">
                          <label
                            htmlFor="reg-phone"
                            className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                          >
                            Phone Number
                          </label>
                          <div className="relative flex items-center">
                            <Phone
                              aria-hidden="true"
                              className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                            />
                            <span className="pointer-events-none absolute left-10 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-neutral-600 tabular-nums">
                              {selectedCountry.dialCode}
                            </span>
                            <input
                              id="reg-phone"
                              type="tel"
                              autoComplete="tel-national"
                              inputMode="tel"
                              required
                              value={phoneLocal}
                              onChange={(e) => {
                                setPhoneLocal(e.target.value);
                                clearFieldError('phone');
                              }}
                              placeholder={selectedCountry.placeholder}
                              aria-invalid={Boolean(fieldErrors.phone)}
                              className={`${inputBaseClass} pl-[5.4rem] pr-4 font-mono tabular-nums ${
                                fieldErrors.phone
                                  ? 'border-[#E50920] bg-red-50/40'
                                  : 'border-neutral-200'
                              }`}
                            />
                          </div>
                          {fieldErrors.phone && (
                            <p className="mt-1.5 text-xs font-medium text-[#E50920]">
                              {fieldErrors.phone}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Date of Birth (required by backend 18+ compliance) */}
                      <div>
                        <label
                          htmlFor="reg-dob"
                          className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-[#101010]"
                        >
                          <span>Date of Birth</span>
                          <span className="text-xs font-normal text-neutral-500">
                            18+ verification required
                          </span>
                        </label>
                        <div className="relative">
                          <Calendar
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                          />
                          <input
                            id="reg-dob"
                            type="date"
                            required
                            max={maxAdultDob}
                            value={dateOfBirth}
                            onChange={(e) => {
                              setDateOfBirth(e.target.value);
                              clearFieldError('dateOfBirth');
                            }}
                            aria-invalid={Boolean(fieldErrors.dateOfBirth)}
                            className={`${inputBaseClass} pl-11 pr-4 ${
                              fieldErrors.dateOfBirth
                                ? 'border-[#E50920] bg-red-50/40'
                                : 'border-neutral-200'
                            }`}
                          />
                        </div>
                        {fieldErrors.dateOfBirth && (
                          <p className="mt-1.5 text-xs font-medium text-[#E50920]">
                            {fieldErrors.dateOfBirth}
                          </p>
                        )}
                      </div>

                      {/* Password */}
                      <div>
                        <label
                          htmlFor="reg-password"
                          className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <Lock
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                          />
                          <input
                            id="reg-password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={8}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              clearFieldError('password');
                              clearFieldError('confirmPassword');
                            }}
                            placeholder="Create a secure password"
                            aria-invalid={Boolean(fieldErrors.password)}
                            className={`${inputBaseClass} pl-11 pr-12 ${
                              fieldErrors.password
                                ? 'border-[#E50920] bg-red-50/40'
                                : 'border-neutral-200'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:text-[#101010] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50920]"
                          >
                            {showPassword ? (
                              <EyeOff className="h-[18px] w-[18px]" />
                            ) : (
                              <Eye className="h-[18px] w-[18px]" />
                            )}
                          </button>
                        </div>

                        {/* Password strength & criteria */}
                        {password.length > 0 && (
                          <div className="mt-2 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              {[1, 2, 3, 4].map((segment) => (
                                <span
                                  key={segment}
                                  className={`h-1 flex-1 rounded-full transition-colors ${
                                    passwordStrength.score >= segment
                                      ? passwordStrength.barClass
                                      : 'bg-neutral-200'
                                  }`}
                                />
                              ))}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className={`font-semibold ${passwordStrength.textClass}`}>
                                {passwordStrength.label}
                              </span>
                              <span className="text-neutral-500">
                                8+ chars · letters &amp; numbers
                              </span>
                            </div>
                          </div>
                        )}
                        {fieldErrors.password && (
                          <p className="mt-1.5 text-xs font-medium text-[#E50920]">
                            {fieldErrors.password}
                          </p>
                        )}
                      </div>

                      {/* Confirm Password */}
                      <div>
                        <label
                          htmlFor="reg-confirm-password"
                          className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                        >
                          Confirm Password
                        </label>
                        <div className="relative">
                          <ShieldCheck
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                          />
                          <input
                            id="reg-confirm-password"
                            type={showConfirmPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            value={confirmPassword}
                            onChange={(e) => {
                              setConfirmPassword(e.target.value);
                              clearFieldError('confirmPassword');
                            }}
                            placeholder="Re-enter your password"
                            aria-invalid={Boolean(fieldErrors.confirmPassword)}
                            className={`${inputBaseClass} pl-11 pr-12 ${
                              fieldErrors.confirmPassword
                                ? 'border-[#E50920] bg-red-50/40'
                                : 'border-neutral-200'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            aria-label={
                              showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                            }
                            className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:text-[#101010] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50920]"
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="h-[18px] w-[18px]" />
                            ) : (
                              <Eye className="h-[18px] w-[18px]" />
                            )}
                          </button>
                        </div>
                        {confirmPassword.length > 0 && confirmPassword === password && !fieldErrors.confirmPassword && (
                          <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <Check className="h-3.5 w-3.5" />
                            Passwords match
                          </p>
                        )}
                        {fieldErrors.confirmPassword && (
                          <p className="mt-1.5 text-xs font-medium text-[#E50920]">
                            {fieldErrors.confirmPassword}
                          </p>
                        )}
                      </div>

                      {/* Optional Referral Code (prefilled from ?ref= or revealed on click) */}
                      {showReferralInput ? (
                        <div>
                          <label
                            htmlFor="reg-referral"
                            className="mb-1.5 block text-[13px] font-semibold text-[#101010]"
                          >
                            Referral Code <span className="font-normal text-neutral-500">(Optional)</span>
                          </label>
                          <div className="relative">
                            <Tag
                              aria-hidden="true"
                              className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-neutral-500"
                            />
                            <input
                              id="reg-referral"
                              type="text"
                              value={referralCode}
                              onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                              placeholder="SB-XXXXXX"
                              className={`${inputBaseClass} border-neutral-200 pl-11 pr-4 font-mono uppercase`}
                            />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowReferralInput(true)}
                            className="text-xs font-semibold text-neutral-600 underline-offset-4 transition-colors hover:text-[#E50920] hover:underline"
                          >
                            Have a referral code?
                          </button>
                        </div>
                      )}

                      {/* Terms & Conditions + Privacy Policy */}
                      <div className="pt-1">
                        <label className="flex min-h-[44px] cursor-pointer items-start gap-3 select-none">
                          <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                            <input
                              type="checkbox"
                              checked={termsAccepted}
                              onChange={(e) => {
                                setTermsAccepted(e.target.checked);
                                clearFieldError('terms');
                              }}
                              className="peer h-5 w-5 cursor-pointer appearance-none rounded-md border border-neutral-300 bg-[#F5F5F5] transition-colors checked:border-[#E50920] checked:bg-[#E50920] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50920] focus-visible:ring-offset-2"
                            />
                            <Check
                              aria-hidden="true"
                              className="pointer-events-none absolute h-3.5 w-3.5 text-white opacity-0 transition-opacity peer-checked:opacity-100"
                            />
                          </span>
                          <span className="text-[13px] leading-relaxed text-neutral-600">
                            I confirm I am at least 18 years old and agree to the{' '}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                setLegalDialog('TERMS');
                              }}
                              className="font-semibold text-[#101010] underline decoration-neutral-400 underline-offset-2 hover:text-[#E50920] hover:decoration-[#E50920]"
                            >
                              Terms and Conditions
                            </button>{' '}
                            and{' '}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                setLegalDialog('PRIVACY');
                              }}
                              className="font-semibold text-[#101010] underline decoration-neutral-400 underline-offset-2 hover:text-[#E50920] hover:decoration-[#E50920]"
                            >
                              Privacy Policy
                            </button>
                            .
                          </span>
                        </label>
                        {fieldErrors.terms && (
                          <p className="mt-1 text-xs font-medium text-[#E50920]">
                            {fieldErrors.terms}
                          </p>
                        )}
                      </div>

                      {/* Primary Red CTA */}
                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={loading}
                          className="inline-flex h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#E50920] px-6 text-[15px] font-bold tracking-[0.08em] text-white uppercase shadow-[0_12px_28px_rgba(229,9,32,0.34)] transition-all duration-150 hover:bg-[#C9071C] hover:shadow-[0_14px_32px_rgba(229,9,32,0.42)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E50920] focus-visible:ring-offset-2"
                        >
                          {loading ? (
                            <>
                              <Loader2 className="h-5 w-5 animate-spin" />
                              <span>CREATING ACCOUNT...</span>
                            </>
                          ) : (
                            <span>CREATE ACCOUNT</span>
                          )}
                        </button>
                      </div>
                    </form>

                    {/* Footer Sign-In Switch */}
                    <div className="mt-6 border-t border-neutral-200 pt-5 text-center text-sm text-neutral-600">
                      Existing account?{' '}
                      <button
                        type="button"
                        onClick={onSignIn}
                        className="font-bold tracking-wide text-[#E50920] underline-offset-4 transition-colors hover:text-[#B80619] hover:underline"
                      >
                        SIGN IN
                      </button>
                    </div>
                  </>
                )}
              </div>
            </section>
          </div>

          {/* Quiet Legal Footer */}
          <footer className="mx-auto mt-6 flex w-full max-w-[540px] flex-wrap items-center justify-between gap-2 text-xs text-[#F5F5F5]/55">
            <span>STRIKEBET · 18+ Play Responsibly</span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setLegalDialog('TERMS')}
                className="transition-colors hover:text-white"
              >
                Terms
              </button>
              <button
                type="button"
                onClick={() => setLegalDialog('PRIVACY')}
                className="transition-colors hover:text-white"
              >
                Privacy Policy
              </button>
            </div>
          </footer>
        </main>
      </div>

      {/* Terms & Privacy Policy Modal */}
      {legalDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={legalDialog === 'TERMS' ? 'Terms and Conditions' : 'Privacy Policy'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[82vh] w-full max-w-lg overflow-hidden rounded-2xl bg-white text-[#101010] shadow-2xl">
            <div className="flex items-center justify-between border-b border-neutral-200 px-6 py-4">
              <h2 className="font-display text-2xl font-bold tracking-wide">
                {legalDialog === 'TERMS' ? 'TERMS AND CONDITIONS' : 'PRIVACY POLICY'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalDialog(null)}
                aria-label="Close dialog"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-[#F5F5F5] hover:text-[#101010]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[58vh] space-y-4 overflow-y-auto px-6 py-5 text-sm leading-relaxed text-neutral-700">
              {legalDialog === 'TERMS' ? (
                <>
                  <p>
                    <strong>1. Eligibility (18+):</strong> STRIKEBET accounts are strictly limited to
                    individuals aged 18 years or older. You must provide accurate personal information
                    and maintain only one account per person.
                  </p>
                  <p>
                    <strong>2. Account Security:</strong> You are responsible for safeguarding your
                    sign-in credentials. Never share your password or verification codes with anyone.
                  </p>
                  <p>
                    <strong>3. Responsible Play:</strong> Daily deposit limits, daily loss limits, and
                    self-exclusion tools are available at any time inside your STRIKEBET account
                    settings.
                  </p>
                  <p>
                    <strong>4. Wallet &amp; Settlements:</strong> Deposits, withdrawals, and match
                    settlements follow official match results and applicable verification rules in
                    Ghana Cedis (GHS).
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>1. Information We Collect:</strong> We collect your full name, email
                    address, phone number, and date of birth strictly to create, verify, and secure
                    your STRIKEBET sportsbook account.
                  </p>
                  <p>
                    <strong>2. Password &amp; Session Protection:</strong> Passwords are never stored
                    in plain text. All credentials are salted and cryptographically hashed on the
                    server, and sessions use signed verification tokens.
                  </p>
                  <p>
                    <strong>3. Data Use &amp; Control:</strong> Your contact details are used for
                    account security alerts, payment confirmations, and regulatory age/KYC checks. We
                    never sell your personal data to third parties.
                  </p>
                </>
              )}
            </div>
            <div className="flex justify-end border-t border-neutral-200 bg-[#F5F5F5] px-6 py-3.5">
              <button
                type="button"
                onClick={() => setLegalDialog(null)}
                className="h-10 rounded-xl bg-[#101010] px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
