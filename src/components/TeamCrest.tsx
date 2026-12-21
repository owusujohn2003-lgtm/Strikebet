import { useState } from 'react';

interface TeamCrestProps {
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string | null;
  size?: number;
}

export function TeamCrest({
  name,
  shortName,
  primaryColor,
  secondaryColor,
  logoUrl,
  size = 28,
}: TeamCrestProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (logoUrl && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="shrink-0 object-contain"
        style={{ width: size, height: size }}
      />
    );
  }

  const textColor =
    primaryColor.toUpperCase() === '#FFFFFF' ||
    primaryColor.toUpperCase() === '#F8FAFC' ||
    primaryColor.toUpperCase() === '#FACC15' ||
    primaryColor.toUpperCase() === '#EAB308'
      ? '#0A0A0C'
      : '#FFFFFF';

  const label = shortName.slice(0, 3).toUpperCase();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      role="img"
      aria-label={`${name} crest`}
      className="shrink-0"
    >
      <path
        d="M18 2L31 6.5V17.5C31 25.5 25.4 31.4 18 34C10.6 31.4 5 25.5 5 17.5V6.5L18 2Z"
        fill={primaryColor}
        stroke={secondaryColor}
        strokeWidth="2.2"
      />
      <path
        d="M18 4.8L28.5 8.5V17.2C28.5 23.6 24.1 28.6 18 31C11.9 28.6 7.5 23.6 7.5 17.2V8.5L18 4.8Z"
        fill="none"
        stroke={textColor}
        strokeOpacity="0.22"
        strokeWidth="0.9"
      />
      <text
        x="18"
        y="21.5"
        textAnchor="middle"
        fill={textColor}
        fontSize="9.5"
        fontWeight="700"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="0.4"
      >
        {label}
      </text>
    </svg>
  );
}

interface LeagueBadgeProps {
  code: string;
  name: string;
  accentColor?: string;
  logoUrl?: string | null;
}

export function LeagueBadge({
  code,
  name,
  accentColor = '#DC2626',
  logoUrl,
}: LeagueBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (logoUrl && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt={`${name} logo`}
        width={20}
        height={20}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-5 w-5 shrink-0 rounded object-contain"
      />
    );
  }

  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      role="img"
      aria-label={`${name} badge`}
      className="shrink-0"
    >
      <rect x="2" y="2" width="20" height="20" rx="5" fill={accentColor} />
      <text
        x="12"
        y="15.2"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="7.4"
        fontWeight="700"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="0.3"
      >
        {code.slice(0, 3)}
      </text>
    </svg>
  );
}
