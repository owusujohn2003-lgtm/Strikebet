import type { BetRecord, BookingCodeRecord } from '../types';
import { STRIKEBET_LOGO_URL } from './brand';

export interface ReceiptLeg {
  matchLabel: string;
  homeTeam?: string;
  awayTeam?: string;
  leagueName: string;
  kickoffAt?: string;
  marketLabel: string;
  selectionLabel: string;
  odds: number;
  status?: string;
}

export interface ReceiptPayload {
  title: string;
  bookingCode: string;
  reference?: string | null;
  status: string;
  mode?: string;
  betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
  stakeGhs: number;
  combinedOdds: number;
  potentialReturnGhs: number;
  createdAt: string;
  legs: ReceiptLeg[];
}

export function formatGhanaDateTime(iso?: string | null): string {
  if (!iso) return 'Kickoff TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Kickoff TBD';
  return (
    d.toLocaleString('en-GB', {
      timeZone: 'Africa/Accra',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).toUpperCase() + ' GMT'
  );
}

export function receiptFromBooking(booking: BookingCodeRecord): ReceiptPayload {
  return {
    title: booking.status === 'ACCEPTED' ? 'BET ACCEPTED RECEIPT' : 'BOOKING SLIP',
    bookingCode: booking.code,
    reference: booking.linkedBetReference ?? null,
    status: booking.status,
    betType: booking.betType,
    stakeGhs: booking.stakeGhs,
    combinedOdds: booking.combinedOdds,
    potentialReturnGhs: booking.potentialReturnGhs,
    createdAt: booking.createdAt,
    legs: booking.selections.map((s) => ({
      matchLabel: s.matchLabel,
      homeTeam: s.homeTeam,
      awayTeam: s.awayTeam,
      leagueName: s.leagueName,
      kickoffAt: s.kickoffAt,
      marketLabel: s.marketLabel,
      selectionLabel: s.selectionLabel,
      odds: s.oddsTaken,
      status: s.status,
    })),
  };
}

export function receiptFromBet(bet: BetRecord): ReceiptPayload {
  const isCashedOut = bet.status === 'CASHED_OUT';
  return {
    title: isCashedOut
      ? bet.isPartialCashout
        ? 'PARTIAL CASHOUT RECEIPT'
        : 'CASHED OUT RECEIPT'
      : bet.status === 'WON'
        ? 'WINNING BET RECEIPT'
        : 'BET ACCEPTED RECEIPT',
    bookingCode: bet.bookingCode || bet.reference,
    reference: bet.reference,
    status: isCashedOut ? 'CASHED OUT' : bet.status,
    mode: bet.mode,
    betType: bet.betType,
    stakeGhs: bet.stakeGhs,
    combinedOdds: bet.combinedOdds,
    potentialReturnGhs: isCashedOut
      ? (bet.cashedOutAmountGhs ?? bet.potentialWinGhs)
      : bet.potentialWinGhs,
    createdAt: bet.createdAt,
    legs: bet.selections.map((s) => ({
      matchLabel: s.matchLabel,
      homeTeam: s.homeTeam,
      awayTeam: s.awayTeam,
      leagueName: s.leagueName,
      kickoffAt: s.kickoffAt,
      marketLabel: s.marketLabel,
      selectionLabel: s.selectionLabel,
      odds: s.oddsTaken,
      status: s.status,
    })),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

export async function downloadReceiptPng(receipt: ReceiptPayload): Promise<string> {
  const width = 720;
  const scale = 2;
  const headerH = 128;
  const codeBoxH = 124;
  const legH = 104;
  const legsSectionH = Math.max(1, receipt.legs.length) * legH + 46;
  const summaryH = 196;
  const footerH = 74;
  const totalH = headerH + codeBoxH + legsSectionH + summaryH + footerH + 40;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');

  ctx.scale(scale, scale);

  // Outer card background
  ctx.fillStyle = '#0B0D10';
  ctx.fillRect(0, 0, width, totalH);

  // Red brand header
  ctx.fillStyle = '#E41827';
  ctx.fillRect(0, 0, width, headerH);

  // Load official STRIKEBET logo image (falls back cleanly to bolt badge if unavailable)
  const logoImg = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = STRIKEBET_LOGO_URL;
  });

  // STRIKEBET official logo badge
  drawRoundedRect(ctx, 32, 30, 56, 56, 12);
  if (logoImg) {
    ctx.save();
    ctx.clip();
    ctx.drawImage(logoImg, 32, 30, 56, 56);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 32, 30, 56, 56, 12);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.fillStyle = '#E41827';
    ctx.beginPath();
    ctx.moveTo(62, 42);
    ctx.lineTo(49, 59);
    ctx.lineTo(59, 59);
    ctx.lineTo(57, 72);
    ctx.lineTo(71, 55);
    ctx.lineTo(61, 55);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'italic 900 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('STRIKEBET', 102, 65);

  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillText(receipt.title, 102, 88);

  // Status badge on header right
  const statusText = receipt.status.toUpperCase();
  ctx.font = '700 13px system-ui, -apple-system, sans-serif';
  const badgeW = Math.max(96, ctx.measureText(statusText).width + 28);
  drawRoundedRect(ctx, width - 36 - badgeW, 44, badgeW, 34, 6);
  ctx.fillStyle = receipt.status === 'PENDING' || receipt.status === 'ACCEPTED' || receipt.status === 'WON' ? '#0D9737' : '#0B0D10';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(statusText, width - 36 - badgeW / 2, 66);
  ctx.textAlign = 'left';

  // White ticket body
  const cardX = 28;
  const cardY = headerH + 20;
  const cardW = width - 56;
  const cardH = totalH - headerH - 40;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 16);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Booking code highlight block
  let y = cardY + 24;
  drawRoundedRect(ctx, cardX + 24, y, cardW - 48, 88, 10);
  ctx.fillStyle = '#0B0D10';
  ctx.fill();

  ctx.fillStyle = '#9CA3AF';
  ctx.font = '700 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('BOOKING CODE', cardX + 44, y + 28);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 36px ui-monospace, SFMono-Regular, Menlo, monospace';
  const codeChars = receipt.bookingCode.split('');
  let codeCursorX = cardX + 44;
  for (const ch of codeChars) {
    ctx.fillText(ch, codeCursorX, y + 69);
    codeCursorX += ctx.measureText(ch).width + 3;
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#9CA3AF';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(formatGhanaDateTime(receipt.createdAt), cardX + cardW - 44, y + 32);
  if (receipt.reference) {
    ctx.fillStyle = '#F87171';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`REF: ${receipt.reference}`, cardX + cardW - 44, y + 58);
  }
  ctx.fillStyle = '#D1D5DB';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${receipt.betType}${receipt.mode ? ` · ${receipt.mode}` : ''} · ${receipt.legs.length} ${receipt.legs.length === 1 ? 'LEG' : 'LEGS'}`,
    cardX + cardW - 44,
    y + 76
  );
  ctx.textAlign = 'left';

  // Selections header
  y += codeBoxH;
  ctx.fillStyle = '#111827';
  ctx.font = '800 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('SELECTIONS', cardX + 24, y);
  ctx.textAlign = 'right';
  ctx.fillText('ODDS', cardX + cardW - 24, y);
  ctx.textAlign = 'left';

  y += 14;
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cardX + 24, y);
  ctx.lineTo(cardX + cardW - 24, y);
  ctx.stroke();

  // Legs
  receipt.legs.forEach((leg, index) => {
    const rowTop = y + index * legH + 14;
    const teamsLabel =
      leg.homeTeam && leg.awayTeam ? `${leg.homeTeam} vs ${leg.awayTeam}` : leg.matchLabel;

    ctx.fillStyle = '#6B7280';
    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      truncateText(ctx, `${leg.leagueName} · ${formatGhanaDateTime(leg.kickoffAt)}`, cardW - 150),
      cardX + 24,
      rowTop + 14
    );

    ctx.fillStyle = '#111827';
    ctx.font = '800 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateText(ctx, teamsLabel, cardW - 150), cardX + 24, rowTop + 39);

    ctx.fillStyle = '#E41827';
    ctx.font = '700 14px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      truncateText(ctx, `${leg.marketLabel}: ${leg.selectionLabel}`, cardW - 150),
      cardX + 24,
      rowTop + 63
    );

    // Odds pill
    drawRoundedRect(ctx, cardX + cardW - 108, rowTop + 18, 84, 42, 8);
    ctx.fillStyle = '#F3F4F6';
    ctx.fill();
    ctx.fillStyle = '#0B0D10';
    ctx.font = '800 19px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(leg.odds.toFixed(2), cardX + cardW - 66, rowTop + 46);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#F3F4F6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX + 24, rowTop + legH - 12);
    ctx.lineTo(cardX + cardW - 24, rowTop + legH - 12);
    ctx.stroke();
  });

  // Summary box
  const sumY = y + receipt.legs.length * legH + 28;
  drawRoundedRect(ctx, cardX + 24, sumY, cardW - 48, 152, 12);
  ctx.fillStyle = '#F9FAFB';
  ctx.fill();
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 1;
  ctx.stroke();

  const drawSummaryRow = (label: string, value: string, rowY: number, highlight = false) => {
    ctx.fillStyle = highlight ? '#111827' : '#4B5563';
    ctx.font = highlight
      ? '800 17px system-ui, -apple-system, sans-serif'
      : '600 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(label, cardX + 44, rowY);
    ctx.textAlign = 'right';
    ctx.fillStyle = highlight ? '#E41827' : '#111827';
    ctx.font = highlight
      ? '900 22px ui-monospace, SFMono-Regular, Menlo, monospace'
      : '700 16px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(value, cardX + cardW - 44, rowY);
    ctx.textAlign = 'left';
  };

  drawSummaryRow('Combined Odds', receipt.combinedOdds.toFixed(2), sumY + 40);
  drawSummaryRow(
    'Total Stake',
    `GHS ${receipt.stakeGhs.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    sumY + 76
  );

  ctx.strokeStyle = '#E5E7EB';
  ctx.beginPath();
  ctx.moveTo(cardX + 44, sumY + 96);
  ctx.lineTo(cardX + cardW - 44, sumY + 96);
  ctx.stroke();

  drawSummaryRow(
    'Potential Return',
    `GHS ${receipt.potentialReturnGhs.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    sumY + 129,
    true
  );

  // Footer
  ctx.fillStyle = '#6B7280';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('18+ PLAY RESPONSIBLY · STRIKEBET GHANA · WWW.STRIKEBET.ONLINE', width / 2, sumY + 188);
  ctx.fillStyle = '#9CA3AF';
  ctx.font = '500 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    'Odds are subject to change until a wager is accepted. Keep your booking code to reload this slip.',
    width / 2,
    sumY + 208
  );
  ctx.textAlign = 'left';

  const safeCode = receipt.bookingCode.replace(/[^A-Za-z0-9_-]/g, '') || 'SLIP';
  const filename = `STRIKEBET-${safeCode}.png`;

  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), 'image/png');
    } catch {
      resolve(null);
    }
  });

  if (blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    return filename;
  }

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return filename;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(ta);
    return copied;
  } catch {
    return false;
  }
}

export function formatBookingShareText(receipt: ReceiptPayload): string {
  const lines = [
    `STRIKEBET ${receipt.status === 'ACCEPTED' ? 'BET RECEIPT' : 'BOOKING SLIP'}`,
    `Code: ${receipt.bookingCode}`,
    ...(receipt.reference ? [`Ref: ${receipt.reference}`] : []),
    `Type: ${receipt.betType} (${receipt.legs.length} ${receipt.legs.length === 1 ? 'leg' : 'legs'})`,
    `Combined Odds: ${receipt.combinedOdds.toFixed(2)}`,
    `Stake: GHS ${receipt.stakeGhs.toFixed(2)}`,
    `Potential Return: GHS ${receipt.potentialReturnGhs.toFixed(2)}`,
    '',
    ...receipt.legs.map(
      (l, idx) => `${idx + 1}. ${l.matchLabel} — ${l.marketLabel}: ${l.selectionLabel} (${l.odds.toFixed(2)})`
    ),
  ];
  return lines.join('\n');
}
