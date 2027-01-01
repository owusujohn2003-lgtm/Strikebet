import type { BetRecord } from '../types';
import { getSystemBetName } from './systemBets';

export function formatMoneyPlain(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function deriveVerifyCode(bet: BetRecord): string {
  const seed = `${bet.reference}|${bet.id}|${bet.createdAt}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  let out = 'GH';
  for (let i = 0; i < 13; i++) {
    const mixed = Math.imul(h1 ^ (h2 >>> (i % 16)), 0x27d4eb2d) + i * 31;
    h1 = (h1 << 5) | (h1 >>> 27);
    h2 = (h2 << 7) | (h2 >>> 25);
    out += alphabet[Math.abs(mixed) % alphabet.length];
  }
  return out;
}

export function deriveBookingCode(bet: BetRecord): string {
  if (bet.bookingCode && bet.bookingCode.trim()) return bet.bookingCode.trim().toUpperCase();
  const clean = bet.reference.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.slice(-6) || 'SB1000';
}

export function formatBetTypeTitle(bet: BetRecord): string {
  if (bet.betType === 'SINGLE') return 'Singles';
  if (bet.betType === 'SYSTEM') {
    return `System · ${getSystemBetName(bet.systemType)}`;
  }
  return 'Multiple';
}

export function formatMatchVersus(leg: BetRecord['selections'][number]): string {
  if (leg.homeTeam && leg.awayTeam) {
    return `${leg.homeTeam} v ${leg.awayTeam}`;
  }
  const parts = leg.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
  if (parts.length >= 2) {
    return `${parts[0].trim()} v ${parts[1].trim()}`;
  }
  return leg.matchLabel;
}

export function formatDayAndMonth(iso?: string | null): { day: string; month: string } {
  if (!iso) return { day: '--', month: '---' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { day: '--', month: '---' };
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: 'short',
  }).formatToParts(d);
  const day = parts.find((p) => p.type === 'day')?.value ?? '--';
  const month = (parts.find((p) => p.type === 'month')?.value ?? '---').toUpperCase();
  return { day, month };
}

export function formatStartsShort(iso?: string | null): string {
  if (!iso) return 'Starts TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Starts TBD';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `Starts ${get('day')}/${get('month')} ${get('hour')}:${get('minute')}`;
}

export function formatDashScore(leg: BetRecord['selections'][number]): string {
  if (typeof leg.homeScore === 'number' && typeof leg.awayScore === 'number') {
    return `${leg.homeScore}-${leg.awayScore}`;
  }
  if (leg.finalScore) {
    const m = leg.finalScore.match(/(\d+)\s*[-:]\s*(\d+)/);
    if (m) return `${m[1]}-${m[2]}`;
    return leg.finalScore;
  }
  return '—';
}

export function formatSpacedColonScore(leg: BetRecord['selections'][number]): string {
  if (typeof leg.homeScore === 'number' && typeof leg.awayScore === 'number') {
    return `${leg.homeScore} : ${leg.awayScore}`;
  }
  if (leg.finalScore) {
    const m = leg.finalScore.match(/(\d+)\s*[-:]\s*(\d+)/);
    if (m) return `${m[1]} : ${m[2]}`;
    return leg.finalScore;
  }
  return '0 : 0';
}

export function formatAllFullTimeScores(bet: BetRecord): string {
  const scores = bet.selections.map((leg) => formatDashScore(leg)).filter((s) => s !== '—');
  if (scores.length === 0) return '—';
  return scores.join(' · ');
}

export function computeLiveOddsTrend(leg: BetRecord['selections'][number]): {
  liveOdds: number;
  direction: 'up' | 'down' | 'steady';
} {
  const placed = Number.isFinite(leg.oddsTaken) ? leg.oddsTaken : 1;
  const current =
    typeof leg.currentOdds === 'number' && Number.isFinite(leg.currentOdds) && leg.currentOdds > 1
      ? leg.currentOdds
      : placed;
  const diff = current - placed;
  if (diff > 0.015) return { liveOdds: current, direction: 'up' };
  if (diff < -0.015) return { liveOdds: current, direction: 'down' };
  return { liveOdds: placed, direction: 'steady' };
}
