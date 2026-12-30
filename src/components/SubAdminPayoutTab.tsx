import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Link2,
  MessageCircle,
  Save,
  Trash2,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import type { PayoutContactConfig } from '../types';

const ALLOWED_WHATSAPP_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'chat.whatsapp.com',
  'whatsapp.com',
  'www.whatsapp.com',
]);

function normalizeWhatsappPreview(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[+\d][\d\s\-().]{6,22}$/.test(trimmed)) {
    let digits = trimmed.replace(/\D/g, '');
    if (digits.length === 10 && digits.startsWith('0')) {
      digits = `233${digits.slice(1)}`;
    }
    if (digits.length >= 7 && digits.length <= 15) {
      return `https://wa.me/${digits}`;
    }
    return null;
  }

  const candidate = /^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com|www\.whatsapp\.com)\//i.test(
    trimmed
  )
    ? `https://${trimmed}`
    : trimmed;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_WHATSAPP_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildWhatsappPayoutHref(baseWhatsappUrl: string, message: string): string | null {
  const safeBase = normalizeWhatsappPreview(baseWhatsappUrl);
  if (!safeBase) return null;
  try {
    const parsed = new URL(safeBase);
    // Group invite links (chat.whatsapp.com) don't accept ?text= cleanly; preserve as-is
    if (parsed.hostname.toLowerCase() === 'chat.whatsapp.com') {
      return parsed.toString();
    }
    if (message.trim()) {
      parsed.searchParams.set('text', message.trim());
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

interface AdminPayoutLinkTabProps {
  initialContact: PayoutContactConfig | null;
  onSaved: (nextContact: PayoutContactConfig, message: string) => Promise<void> | void;
}

export function AdminPayoutLinkTab({ initialContact, onSaved }: AdminPayoutLinkTabProps) {
  const [whatsappUrl, setWhatsappUrl] = useState(initialContact?.whatsappUrl ?? '');
  const [contactName, setContactName] = useState(initialContact?.contactName ?? '');
  const [note, setNote] = useState(initialContact?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  useEffect(() => {
    setWhatsappUrl(initialContact?.whatsappUrl ?? '');
    setContactName(initialContact?.contactName ?? '');
    setNote(initialContact?.note ?? '');
  }, [initialContact?.whatsappUrl, initialContact?.contactName, initialContact?.note]);

  const previewUrl = useMemo(() => normalizeWhatsappPreview(whatsappUrl), [whatsappUrl]);
  const isInvalidNonEmpty = whatsappUrl.trim().length > 0 && !previewUrl;

  async function saveConfig(nextUrl: string, nextName: string, nextNote: string) {
    setError(null);
    setSavedBanner(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; payoutContact: PayoutContactConfig }>(
        '/api/admin/payout-link',
        {
          method: 'PUT',
          body: JSON.stringify({
            whatsappUrl: nextUrl.trim(),
            contactName: nextName.trim(),
            note: nextNote.trim(),
          }),
        }
      );
      setWhatsappUrl(res.payoutContact.whatsappUrl);
      setContactName(res.payoutContact.contactName);
      setNote(res.payoutContact.note);
      const msg = res.payoutContact.whatsappUrl
        ? `Sub-Admin WhatsApp payout link saved (${res.payoutContact.whatsappUrl}).`
        : 'Sub-Admin WhatsApp payout link cleared.';
      setSavedBanner(msg);
      await onSaved(res.payoutContact, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save WhatsApp payout link.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isInvalidNonEmpty || saving) return;
    void saveConfig(whatsappUrl, contactName, note);
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Link2 className="h-4.5 w-4.5 text-[#0D9737]" />
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                Sub-Admin WhatsApp Payout Link
              </h2>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Insert the official WhatsApp link or WhatsApp phone number that Sub-Admins will tap on
              in their Request Payout tab to message you directly for commission payouts.
            </p>
          </div>
          {initialContact?.updatedAt && (
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Updated {new Date(initialContact.updatedAt).toLocaleString()}
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </div>
      )}

      {savedBanner && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{savedBanner}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]"
      >
        <div className="space-y-1.5">
          <label
            htmlFor="payout-whatsapp-url"
            className="block text-xs font-bold text-neutral-900 dark:text-white"
          >
            WhatsApp Account Link or Phone Number
          </label>
          <input
            id="payout-whatsapp-url"
            type="text"
            value={whatsappUrl}
            onChange={(e) => setWhatsappUrl(e.target.value)}
            placeholder="https://wa.me/233241234567 or 0241234567"
            className="h-11 w-full rounded-lg border border-neutral-300 bg-white px-3.5 font-mono text-xs text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
          />
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Accepts an official WhatsApp link (e.g.{' '}
            <span className="font-mono">https://wa.me/233241234567</span>) or a WhatsApp number
            (Ghana numbers like <span className="font-mono">0241234567</span> automatically format
            to <span className="font-mono">https://wa.me/233241234567</span>).
          </p>
          {isInvalidNonEmpty && (
            <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
              Please enter a valid https://wa.me/... link or 7–15 digit WhatsApp phone number.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="payout-contact-name"
              className="block text-xs font-bold text-neutral-900 dark:text-white"
            >
              Payout Contact Name (Optional)
            </label>
            <input
              id="payout-contact-name"
              type="text"
              maxLength={80}
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Main Admin Payout Desk"
              className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="payout-instructions"
              className="block text-xs font-bold text-neutral-900 dark:text-white"
            >
              Payout Instructions for Sub-Admins (Optional)
            </label>
            <input
              id="payout-instructions"
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Include your MTN MoMo / Telecel Cash number when requesting payout."
              className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
            />
          </div>
        </div>

        {previewUrl && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                Active Link Preview for Sub-Admins
              </p>
              <p className="mt-0.5 truncate font-mono text-xs text-emerald-800 dark:text-emerald-300">
                {previewUrl}
              </p>
            </div>
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-white px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:bg-[#121216] dark:text-emerald-400"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Test WhatsApp Link
            </a>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          {initialContact?.whatsappUrl ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveConfig('', '', '')}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-neutral-300 px-3.5 text-xs font-semibold text-neutral-700 hover:border-red-500 hover:text-red-600 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Link
            </button>
          ) : (
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Saved directly to PostgreSQL for all Sub-Admins.
            </span>
          )}

          <button
            type="submit"
            disabled={saving || isInvalidNonEmpty}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0D9737] px-5 text-xs font-bold text-white transition-colors hover:bg-[#0B802E] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving Payout Link...' : 'Save WhatsApp Payout Link'}
          </button>
        </div>
      </form>
    </div>
  );
}

interface RequestPayoutTabProps {
  operatorName: string;
  operatorEmail: string;
  referralCode: string;
  commissionOwedGhs: number;
  paidOutGhs: number;
  outstandingGhs: number;
  payoutContact: PayoutContactConfig | null;
}

export function RequestPayoutTab({
  operatorName,
  operatorEmail,
  referralCode,
  commissionOwedGhs,
  paidOutGhs,
  outstandingGhs,
  payoutContact,
}: RequestPayoutTabProps) {
  const [requestedAmount, setRequestedAmount] = useState(
    outstandingGhs > 0 ? outstandingGhs.toFixed(2) : ''
  );
  const [momoNote, setMomoNote] = useState('');

  useEffect(() => {
    setRequestedAmount(outstandingGhs > 0 ? outstandingGhs.toFixed(2) : '');
  }, [outstandingGhs]);

  const payoutMessage = useMemo(() => {
    const amountNum = Number(requestedAmount);
    const amountText =
      Number.isFinite(amountNum) && amountNum > 0
        ? formatGhs(amountNum)
        : formatGhs(outstandingGhs);
    const lines = [
      'Hello, I am requesting my STRIKEBET Sub-Admin payout.',
      `Sub-Admin: ${operatorName} (${operatorEmail})`,
      `Referral Code: ${referralCode}`,
      `Requested Payout Amount: ${amountText}`,
      `Outstanding Commission Balance: ${formatGhs(outstandingGhs)}`,
    ];
    if (momoNote.trim()) {
      lines.push(`Payout Details / MoMo: ${momoNote.trim()}`);
    }
    return lines.join('\n');
  }, [operatorName, operatorEmail, referralCode, requestedAmount, outstandingGhs, momoNote]);

  const whatsappHref = useMemo(() => {
    if (!payoutContact?.whatsappUrl) return null;
    return buildWhatsappPayoutHref(payoutContact.whatsappUrl, payoutMessage);
  }, [payoutContact?.whatsappUrl, payoutMessage]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4.5 w-4.5 text-[#0D9737]" />
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                Request Sub-Admin Payout
              </h2>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Review your available commission balance and tap the WhatsApp payout button below to
              open the official payout WhatsApp account with your payout details pre-filled.
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-neutral-600 dark:text-neutral-300">
            Code: {referralCode}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-[#17181E]">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Total Commission Earned
            </p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(commissionOwedGhs)}
            </p>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-[#17181E]">
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Paid Out So Far
            </p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-neutral-700 dark:text-neutral-200">
              {formatGhs(paidOutGhs)}
            </p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              Outstanding Payout Balance
            </p>
            <p className="mt-1 font-mono text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatGhs(outstandingGhs)}
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        {payoutContact?.contactName && (
          <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            Payout Contact:{' '}
            <span className="text-[#0D9737] dark:text-emerald-400">
              {payoutContact.contactName}
            </span>
          </div>
        )}

        {payoutContact?.note && (
          <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-[#17181E] dark:text-neutral-300">
            {payoutContact.note}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="subadmin-payout-amount"
              className="block text-xs font-bold text-neutral-900 dark:text-white"
            >
              Amount to Request (GHS)
            </label>
            <input
              id="subadmin-payout-amount"
              type="number"
              min="0"
              step="0.01"
              value={requestedAmount}
              onChange={(e) => setRequestedAmount(e.target.value)}
              placeholder={outstandingGhs.toFixed(2)}
              className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-xs tabular-nums text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="subadmin-payout-momo"
              className="block text-xs font-bold text-neutral-900 dark:text-white"
            >
              Your Mobile Money / Bank Details (Optional)
            </label>
            <input
              id="subadmin-payout-momo"
              type="text"
              maxLength={140}
              value={momoNote}
              onChange={(e) => setMomoNote(e.target.value)}
              placeholder="MTN MoMo 024 XXX XXXX · Registered Name"
              className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#17181E] dark:text-white"
            />
          </div>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-[#17181E]">
          <p className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            WhatsApp Message Preview
          </p>
          <pre className="mt-1.5 whitespace-pre-wrap font-sans text-xs leading-relaxed text-neutral-800 dark:text-neutral-200">
            {payoutMessage}
          </pre>
        </div>

        {whatsappHref ? (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Tapping the button opens WhatsApp directly to message the Main Admin for your payout.
            </p>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 text-xs font-extrabold text-neutral-950 shadow-sm transition-colors hover:bg-[#1EBE5B]"
            >
              <MessageCircle className="h-4 w-4" />
              Request Payout on WhatsApp
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950 dark:border-amber-700/40 dark:bg-amber-950/25 dark:text-amber-200">
            The Main Admin has not inserted a WhatsApp payout link yet. Please ask the Main Admin to
            set it under the Payout Link tab on the Admin Dashboard.
          </div>
        )}
      </section>
    </div>
  );
}
