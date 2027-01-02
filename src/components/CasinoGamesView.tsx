import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ExternalLink,
  Heart,
  Home,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  CasinoCategoryConfig,
  CasinoGame,
  CasinoRoundResult,
  UserProfile,
} from '../types';

interface CasinoGamesViewProps {
  user: UserProfile | null;
  onRequireAuth: () => void;
}

interface CasinoCatalogueResponse {
  configured: boolean;
  gamedata365Configured?: boolean;
  aggregatorConfigured?: boolean;
  providerMode?: 'BOTH' | 'GAMEDATA365' | 'AGGREGATOR' | 'UNCONFIGURED';
  providerName: string;
  missingEnvKeys: string[];
  message: string;
  error: string | null;
  categories: CasinoCategoryConfig[];
  games: CasinoGame[];
}

type LobbySectionKey =
  | 'HOME'
  | 'ALL'
  | 'CRASH_GAMES'
  | 'POPULAR'
  | 'HIDDEN_GEMS'
  | 'SLOTS'
  | 'LIVE_CASINO'
  | 'FAVORITES';

interface LobbyGameTile {
  id: string;
  name: string;
  subtitle?: string;
  provider: string;
  providerId: string;
  section: 'CRASH_GAMES' | 'POPULAR' | 'HIDDEN_GEMS' | 'SLOTS' | 'LIVE_CASINO';
  topRank?: number;
  imageUrl?: string | null;
  artStyle:
    | 'IMAGE'
    | 'HIGH_FLYER'
    | 'SIGNAL_LOST'
    | 'JETX'
    | 'SKY_LEGENDS'
    | 'SPIN_MATCH'
    | 'GOLD_DROPS'
    | 'ROYAL_VAULT'
    | 'MYSTIC_MINES'
    | 'PENALTY_RUSH'
    | 'DICE_BLAZE'
    | 'PLINKO_STRIKE';
  supportsDemo: boolean;
  available: boolean;
  rtpPercent?: number;
  isLiveAggregator?: boolean;
  feedSource?: 'GAMEDATA365' | 'AGGREGATOR';
  lastResult?: string | null;
  recentResults?: CasinoRoundResult[];
  lastUpdated?: string | null;
}

const IMG_AVIATOR = '/src/assets/images/game_aviator_1797870504130.jpg';
const IMG_STRIKE_JET = '/src/assets/images/game_strike_jet_1797870504253.jpg';
const IMG_STRIKE_HERO = '/src/assets/images/game_strike_hero_1797870505840.jpg';
const IMG_JET_SET_GO = '/src/assets/images/game_jet_set_go_1797870505873.jpg';
const IMG_STRIKE_KICK = '/src/assets/images/game_strike_kick_1797870508018.jpg';
const IMG_HOT_TO_BURN = '/src/assets/images/game_hot_to_burn_1797870506263.jpg';

const LOBBY_SHOWCASE_GAMES: LobbyGameTile[] = [
  {
    id: 'aviator',
    name: 'Aviator',
    provider: 'Spribe',
    providerId: 'SPRIBE',
    section: 'CRASH_GAMES',
    topRank: 1,
    imageUrl: IMG_AVIATOR,
    artStyle: 'IMAGE',
    supportsDemo: true,
    available: true,
    rtpPercent: 97.0,
  },
  {
    id: 'strike-jet',
    name: 'Strike Jet',
    provider: 'STRIKE Games',
    providerId: 'STRIKE_GAMES',
    section: 'CRASH_GAMES',
    topRank: 2,
    imageUrl: IMG_STRIKE_JET,
    artStyle: 'IMAGE',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.8,
  },
  {
    id: 'strike-hero',
    name: 'Strike Hero',
    provider: 'STRIKE Games',
    providerId: 'STRIKE_GAMES',
    section: 'POPULAR',
    topRank: 3,
    imageUrl: IMG_STRIKE_HERO,
    artStyle: 'IMAGE',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.5,
  },
  {
    id: 'high-flyer',
    name: 'High Flyer',
    subtitle: '1,000,000x',
    provider: 'Pragmatic Play',
    providerId: 'PRAGMATIC',
    section: 'POPULAR',
    topRank: 4,
    artStyle: 'HIGH_FLYER',
    supportsDemo: true,
    available: true,
    rtpPercent: 97.0,
  },
  {
    id: 'jet-set-go',
    name: 'Jet Set Go',
    provider: 'Ligas Gaming',
    providerId: 'LIGAS',
    section: 'CRASH_GAMES',
    topRank: 5,
    imageUrl: IMG_JET_SET_GO,
    artStyle: 'IMAGE',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.4,
  },
  {
    id: 'signal-lost',
    name: 'Signal Lost',
    subtitle: 'CURSED HOSPITAL',
    provider: 'Ligas Gaming',
    providerId: 'LIGAS',
    section: 'CRASH_GAMES',
    topRank: 6,
    artStyle: 'SIGNAL_LOST',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.2,
  },
  {
    id: 'jetx',
    name: 'JetX',
    provider: 'SmartSoft',
    providerId: 'SMARTSOFT',
    section: 'CRASH_GAMES',
    topRank: 7,
    artStyle: 'JETX',
    supportsDemo: true,
    available: true,
    rtpPercent: 97.0,
  },
  {
    id: 'strike-kick',
    name: 'Strike Kick',
    provider: 'STRIKE Games',
    providerId: 'STRIKE_GAMES',
    section: 'POPULAR',
    topRank: 8,
    imageUrl: IMG_STRIKE_KICK,
    artStyle: 'IMAGE',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.7,
  },
  {
    id: 'hot-to-burn',
    name: 'Hot to Burn',
    provider: 'Pragmatic Play',
    providerId: 'PRAGMATIC',
    section: 'POPULAR',
    topRank: 9,
    imageUrl: IMG_HOT_TO_BURN,
    artStyle: 'IMAGE',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.7,
  },
  {
    id: 'spin-match',
    name: 'Spin Match',
    provider: 'STRIKE Games',
    providerId: 'STRIKE_GAMES',
    section: 'POPULAR',
    topRank: 10,
    artStyle: 'SPIN_MATCH',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.1,
  },
  {
    id: 'sky-legends',
    name: 'Sky Legends',
    provider: 'SmartSoft',
    providerId: 'SMARTSOFT',
    section: 'CRASH_GAMES',
    artStyle: 'SKY_LEGENDS',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.5,
  },
  {
    id: 'gold-drops',
    name: 'Gold Drops',
    provider: 'Pragmatic Play',
    providerId: 'PRAGMATIC',
    section: 'HIDDEN_GEMS',
    artStyle: 'GOLD_DROPS',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.5,
  },
  {
    id: 'royal-vault',
    name: 'Royal Vault',
    provider: 'Ligas Gaming',
    providerId: 'LIGAS',
    section: 'HIDDEN_GEMS',
    artStyle: 'ROYAL_VAULT',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.3,
  },
  {
    id: 'mystic-mines',
    name: 'Mystic Mines',
    provider: 'Spribe',
    providerId: 'SPRIBE',
    section: 'HIDDEN_GEMS',
    artStyle: 'MYSTIC_MINES',
    supportsDemo: true,
    available: true,
    rtpPercent: 97.0,
  },
  {
    id: 'penalty-rush',
    name: 'Penalty Rush',
    provider: 'STRIKE Games',
    providerId: 'STRIKE_GAMES',
    section: 'HIDDEN_GEMS',
    artStyle: 'PENALTY_RUSH',
    supportsDemo: true,
    available: true,
    rtpPercent: 96.4,
  },
  {
    id: 'dice-blaze',
    name: 'Dice Blaze',
    provider: 'Spribe',
    providerId: 'SPRIBE',
    section: 'HIDDEN_GEMS',
    artStyle: 'DICE_BLAZE',
    supportsDemo: true,
    available: true,
    rtpPercent: 97.0,
  },
  {
    id: 'plinko-strike',
    name: 'Plinko Strike',
    provider: 'SmartSoft',
    providerId: 'SMARTSOFT',
    section: 'HIDDEN_GEMS',
    artStyle: 'PLINKO_STRIKE',
    supportsDemo: true,
    available: true,
    rtpPercent: 97.2,
  },
];

const PROVIDERS = [
  { id: 'STRIKE_GAMES', name: 'STRIKE Games' },
  { id: 'LIGAS', name: 'Ligas Gaming' },
  { id: 'PRAGMATIC', name: 'Pragmatic Play' },
  { id: 'SPRIBE', name: 'Spribe' },
  { id: 'SMARTSOFT', name: 'SmartSoft' },
];

const DROPDOWN_ITEMS: Array<{ key: LobbySectionKey; label: string }> = [
  { key: 'HOME', label: 'Home' },
  { key: 'ALL', label: 'All Games' },
  { key: 'CRASH_GAMES', label: 'Crash Games' },
  { key: 'LIVE_CASINO', label: 'Live Casino' },
  { key: 'POPULAR', label: 'Popular' },
  { key: 'HIDDEN_GEMS', label: 'Hidden Gems' },
  { key: 'FAVORITES', label: 'Favorites' },
];

function safeHttpsUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function RankRibbon({ rank }: { rank: number }) {
  return (
    <div className="pointer-events-none absolute left-0 top-0 z-10">
      <svg width="32" height="44" viewBox="0 0 32 44" aria-hidden="true" className="drop-shadow">
        <path d="M0 0 H32 V42 L16 33 L0 42 Z" fill="#D81924" />
      </svg>
      <span className="absolute inset-x-0 top-1.5 text-center font-display text-[17px] font-black leading-none text-white">
        {rank}
      </span>
    </div>
  );
}

function CustomGameCover({ tile }: { tile: LobbyGameTile }) {
  if (tile.imageUrl) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-[#14171D]">
        <img
          src={tile.imageUrl}
          alt={tile.name}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent px-2 pb-2 pt-7">
          <div className="truncate text-center font-display text-[14px] font-black uppercase tracking-wide text-white drop-shadow">
            {tile.name}
          </div>
        </div>
      </div>
    );
  }

  switch (tile.artStyle) {
    case 'HIGH_FLYER':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(155deg,#4C1D95_0%,#7E22CE_52%,#3B0764_100%)] p-2.5 text-white">
          <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/20 ring-2 ring-amber-300/60">
            <svg viewBox="0 0 36 36" className="h-8 w-8 text-amber-300" fill="currentColor">
              <path d="M32 6L4 17l10 3.5L26 11l-9 12.5L27 30 32 6z" />
            </svg>
          </div>
          <div className="text-center">
            <div className="rounded bg-indigo-950/75 px-2 py-0.5 font-display text-[13px] font-black uppercase tracking-wider text-amber-300">
              HIGH FLYER
            </div>
            <div className="mt-1 font-mono text-[11px] font-black text-white/95">1,000,000x</div>
          </div>
        </div>
      );
    case 'SIGNAL_LOST':
      return (
        <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[radial-gradient(circle_at_50%_30%,#3F3F46_0%,#18181B_55%,#09090B_100%)] p-2 text-white">
          <div className="flex items-center justify-between font-mono text-[8px] text-neutral-300">
            <span>CAM 02</span>
            <span className="text-red-500">REC ●</span>
          </div>
          <div className="mx-auto my-auto flex h-14 w-14 items-center justify-center rounded-full border border-red-500/40 bg-black/50">
            <svg viewBox="0 0 36 36" className="h-9 w-9 text-red-500" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 18h6l3-9 5 18 4-12 3 3h7" />
            </svg>
          </div>
          <div className="text-center">
            <div className="font-display text-[14px] font-black uppercase leading-tight tracking-wide text-white drop-shadow-[0_1px_4px_rgba(228,24,39,0.9)]">
              SIGNAL LOST
            </div>
            <div className="text-[8px] font-bold tracking-widest text-red-300">CURSED HOSPITAL</div>
          </div>
        </div>
      );
    case 'JETX':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_60%_35%,#422006_0%,#09090B_72%)] p-3 text-white">
          <svg viewBox="0 0 100 50" className="mb-1 h-12 w-24 text-yellow-300" fill="currentColor">
            <path d="M88 8L18 32l24 3 16 10 4-13 26-24z" />
          </svg>
          <div className="font-display text-2xl font-black italic tracking-tight text-white">
            Jet<span className="text-yellow-300">X</span>
          </div>
        </div>
      );
    case 'SKY_LEGENDS':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(180deg,#0EA5E9_0%,#F97316_65%,#7C2D12_100%)] p-2.5 text-white">
          <svg viewBox="0 0 80 40" className="mt-5 h-11 w-20 text-white drop-shadow" fill="currentColor">
            <path d="M72 14L44 18 28 4l-6 2 8 13-14 2-6-6-4 1 4 9-4 9 4 1 6-6 14 2-8 13 6 2 16-14 28 4c4 0 4-4 0-4z" />
          </svg>
          <div className="text-center font-display text-[14px] font-black uppercase tracking-wide text-white drop-shadow">
            SKY LEGENDS
          </div>
        </div>
      );
    case 'SPIN_MATCH':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[radial-gradient(circle_at_50%_38%,#1D4ED8_0%,#7C2D12_68%,#270B05_100%)] p-2.5 text-white">
          <div className="mt-2 grid h-16 w-16 grid-cols-2 overflow-hidden rounded-full border-[3px] border-amber-300 shadow-lg">
            <div className="flex items-center justify-center bg-[#0D9737] font-mono text-[10px] font-black">x6</div>
            <div className="flex items-center justify-center bg-[#E41827] font-mono text-[10px] font-black">x24</div>
            <div className="flex items-center justify-center bg-[#F59E0B] font-mono text-[10px] font-black text-black">x54</div>
            <div className="flex items-center justify-center bg-[#2563EB] font-mono text-[10px] font-black">WILD</div>
          </div>
          <div className="text-center font-display text-[15px] font-black uppercase leading-none tracking-wide text-amber-200 drop-shadow">
            SPIN MATCH
          </div>
        </div>
      );
    case 'GOLD_DROPS':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(155deg,#1E293B_0%,#92400E_55%,#451A03_100%)] p-2.5 text-white">
          <div className="mt-4 flex gap-1">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-yellow-200 bg-amber-400 font-mono text-xs font-black text-amber-950 shadow"
              >
                ₵
              </span>
            ))}
          </div>
          <div className="font-display text-[14px] font-black uppercase tracking-wide text-amber-200">
            GOLD DROPS
          </div>
        </div>
      );
    case 'ROYAL_VAULT':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(160deg,#7F1D1D_0%,#450A0A_65%,#111827_100%)] p-2.5 text-white">
          <div className="mt-4 flex h-13 w-13 items-center justify-center rounded-xl border-2 border-amber-300/80 bg-amber-500/20 font-display text-lg font-black text-amber-300">
            777
          </div>
          <div className="font-display text-[14px] font-black uppercase tracking-wide text-white">
            ROYAL VAULT
          </div>
        </div>
      );
    case 'MYSTIC_MINES':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(155deg,#064E3B_0%,#0F172A_80%)] p-2.5 text-white">
          <div className="mt-3 grid grid-cols-3 gap-1">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <span
                key={n}
                className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-black ${
                  n === 2 || n === 5 ? 'bg-emerald-400 text-emerald-950' : 'bg-white/15 text-white/70'
                }`}
              >
                {n === 2 || n === 5 ? '◆' : '·'}
              </span>
            ))}
          </div>
          <div className="font-display text-[13px] font-black uppercase tracking-wide text-emerald-200">
            MYSTIC MINES
          </div>
        </div>
      );
    case 'PENALTY_RUSH':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(160deg,#14532D_0%,#064E3B_55%,#0B0D10_100%)] p-2.5 text-white">
          <div className="mt-4 flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/80 bg-white/15 font-display text-sm font-black">
            GOAL
          </div>
          <div className="font-display text-[13px] font-black uppercase tracking-wide text-white">
            PENALTY RUSH
          </div>
        </div>
      );
    case 'DICE_BLAZE':
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(155deg,#991B1B_0%,#EA580C_60%,#1F2937_100%)] p-2.5 text-white">
          <div className="mt-4 flex gap-1.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white font-mono text-base font-black text-[#E41827] shadow">
              6
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white font-mono text-base font-black text-[#0B0D10] shadow">
              6
            </span>
          </div>
          <div className="font-display text-[14px] font-black uppercase tracking-wide text-white">
            DICE BLAZE
          </div>
        </div>
      );
    default:
      return (
        <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-[linear-gradient(155deg,#1E1B4B_0%,#9D174D_65%,#0B0D10_100%)] p-2.5 text-white">
          <div className="mt-4 flex flex-col items-center gap-1">
            <div className="flex gap-1.5">
              <span className="h-2 w-2 rounded-full bg-white" />
              <span className="h-2 w-2 rounded-full bg-amber-300" />
            </div>
            <div className="flex gap-1.5">
              <span className="h-2 w-2 rounded-full bg-white" />
              <span className="h-2 w-2 rounded-full bg-white" />
              <span className="h-2 w-2 rounded-full bg-white" />
            </div>
            <div className="mt-1 flex gap-1 font-mono text-[9px] font-black">
              <span className="rounded bg-emerald-500 px-1">2x</span>
              <span className="rounded bg-[#E41827] px-1">10x</span>
              <span className="rounded bg-amber-400 px-1 text-black">50x</span>
            </div>
          </div>
          <div className="font-display text-[13px] font-black uppercase tracking-wide text-white">
            {tile.name}
          </div>
        </div>
      );
  }
}

function ProviderLogo({ id }: { id: string }) {
  if (id === 'STRIKE_GAMES') {
    return (
      <div className="flex items-center gap-1 whitespace-nowrap">
        <span className="font-display text-[18px] font-black italic tracking-tight text-[#E41827]">
          STRIKE
        </span>
        <span className="rounded-full bg-[#E41827] px-2 py-0.5 font-display text-[10px] font-black uppercase tracking-wide text-white">
          GAMES
        </span>
      </div>
    );
  }
  if (id === 'LIGAS') {
    return (
      <div className="flex flex-col items-center leading-none">
        <span className="font-display text-[21px] font-black italic tracking-wider text-[#64748B]">
          LIGAS
        </span>
        <span className="mt-0.5 text-[9px] font-extrabold tracking-[0.22em] text-[#475569]">
          GAMING
        </span>
      </div>
    );
  }
  if (id === 'PRAGMATIC') {
    return (
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-[12px] font-black tracking-tight text-[#111827]">PRAGMATIC</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#F59E0B] text-[9px] font-black text-[#111827]">
          PLAY
        </span>
      </div>
    );
  }
  if (id === 'SPRIBE') {
    return (
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#0D9737] font-display text-xs font-black text-white">
          S
        </span>
        <span className="font-display text-[18px] font-black tracking-wider text-[#111827]">
          SPRIBE
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1 whitespace-nowrap">
      <span className="font-display text-[16px] font-black tracking-wide text-[#0F172A]">
        SMART
      </span>
      <span className="font-display text-[16px] font-black tracking-wide text-[#E41827]">
        SOFT
      </span>
    </div>
  );
}

export function CasinoGamesView({ user, onRequireAuth }: CasinoGamesViewProps) {
  const [section, setSection] = useState<LobbySectionKey>('HOME');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('strikebet_fav_games');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [apiData, setApiData] = useState<CasinoCatalogueResponse | null>(null);
  const [selectedGame, setSelectedGame] = useState<LobbyGameTile | null>(null);
  const [launchingMode, setLaunchingMode] = useState<'DEMO' | 'REAL' | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launchSession, setLaunchSession] = useState<{
    gameName: string;
    mode: 'DEMO' | 'REAL';
    launchUrl: string;
    sessionRef: string;
  } | null>(null);
  const [liveFeedModal, setLiveFeedModal] = useState<{
    gameId: string;
    gameName: string;
    provider: string;
    sessionRef: string;
    results: CasinoRoundResult[];
    fetchedAt: string;
    notice?: string;
    loading?: boolean;
  } | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiFetch<CasinoCatalogueResponse>('/api/casino/games')
      .then((res) => setApiData(res))
      .catch(() => {});
  }, []);

  async function refreshLiveFeedModal(gameId: string) {
    setLiveFeedModal((prev) => (prev ? { ...prev, loading: true } : prev));
    try {
      const res = await apiFetch<{
        ok: boolean;
        results: CasinoRoundResult[];
        fetchedAt: string;
        error?: string;
      }>(`/api/casino/gamedata365/results?gameId=${encodeURIComponent(gameId)}&limit=25`);
      setLiveFeedModal((prev) =>
        prev && prev.gameId === gameId
          ? {
              ...prev,
              results: Array.isArray(res.results) ? res.results : prev.results,
              fetchedAt: res.fetchedAt || new Date().toISOString(),
              notice: res.error || prev.notice,
              loading: false,
            }
          : prev
      );
    } catch (err) {
      setLiveFeedModal((prev) =>
        prev
          ? {
              ...prev,
              notice: err instanceof Error ? err.message : 'Unable to refresh GameData365 live results.',
              loading: false,
            }
          : prev
      );
    }
  }

  useEffect(() => {
    if (!liveFeedModal?.gameId) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void refreshLiveFeedModal(liveFeedModal.gameId);
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [liveFeedModal?.gameId]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  function toggleFavorite(gameId: string, e: React.MouseEvent) {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId];
      try {
        localStorage.setItem('strikebet_fav_games', JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  }

  // Merge live aggregator titles when configured; otherwise render the curated visual showcase
  const allTiles: LobbyGameTile[] = useMemo(() => {
    if (apiData?.configured && apiData.games.length > 0) {
      return apiData.games.map((g, idx) => ({
        id: g.id,
        name: g.name,
        provider: g.provider,
        providerId: g.provider.toUpperCase().replace(/\s+/g, '_'),
        section:
          g.category === 'CRASH_GAMES'
            ? 'CRASH_GAMES'
            : g.category === 'POPULAR'
              ? 'POPULAR'
              : g.category === 'NEW_GAMES'
                ? 'HIDDEN_GEMS'
                : g.category === 'LIVE_CASINO'
                  ? 'LIVE_CASINO'
                  : 'SLOTS',
        topRank: idx < 10 ? idx + 1 : undefined,
        imageUrl: safeHttpsUrl(g.thumbnailUrl),
        artStyle: 'IMAGE',
        supportsDemo: g.supportsDemo,
        available: g.available,
        rtpPercent: g.rtpPercent,
        isLiveAggregator: true,
        feedSource: g.feedSource,
        lastResult: g.lastResult ?? null,
        recentResults: g.recentResults ?? [],
        lastUpdated: g.lastUpdated ?? null,
      }));
    }
    return LOBBY_SHOWCASE_GAMES;
  }, [apiData]);

  const query = search.trim().toLowerCase();
  const isFiltered = Boolean(query) || Boolean(selectedProvider) || section !== 'HOME';

  const filteredTiles = useMemo(() => {
    let list = allTiles;
    if (section === 'FAVORITES') {
      list = list.filter((g) => favorites.includes(g.id));
    } else if (
      section === 'CRASH_GAMES' ||
      section === 'LIVE_CASINO' ||
      section === 'POPULAR' ||
      section === 'HIDDEN_GEMS'
    ) {
      list = list.filter((g) => g.section === section);
    }
    if (selectedProvider) {
      list = list.filter((g) => g.providerId === selectedProvider);
    }
    if (query) {
      list = list.filter(
        (g) => g.name.toLowerCase().includes(query) || g.provider.toLowerCase().includes(query)
      );
    }
    return list;
  }, [allTiles, section, selectedProvider, query, favorites]);

  const top10Games = useMemo(
    () =>
      allTiles
        .filter((g) => typeof g.topRank === 'number')
        .sort((a, b) => (a.topRank ?? 99) - (b.topRank ?? 99))
        .slice(0, 10),
    [allTiles]
  );

  const crashGames = useMemo(() => {
    const preferredOrder = ['jet-set-go', 'signal-lost', 'jetx', 'sky-legends', 'aviator', 'strike-jet'];
    const list = allTiles.filter((g) => g.section === 'CRASH_GAMES');
    return list.sort((a, b) => {
      const ia = preferredOrder.indexOf(a.id);
      const ib = preferredOrder.indexOf(b.id);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [allTiles]);

  const popularGames = useMemo(() => {
    const preferredOrder = ['strike-kick', 'hot-to-burn', 'spin-match', 'high-flyer', 'strike-hero'];
    const list = allTiles.filter((g) => g.section === 'POPULAR');
    return list.sort((a, b) => {
      const ia = preferredOrder.indexOf(a.id);
      const ib = preferredOrder.indexOf(b.id);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [allTiles]);

  const hiddenGems = useMemo(
    () => allTiles.filter((g) => g.section === 'HIDDEN_GEMS'),
    [allTiles]
  );

  const liveCasinoGames = useMemo(
    () => allTiles.filter((g) => g.section === 'LIVE_CASINO'),
    [allTiles]
  );

  async function handleLaunchGame(tile: LobbyGameTile, mode: 'DEMO' | 'REAL') {
    if (!user) {
      setSelectedGame(null);
      onRequireAuth();
      return;
    }
    setLaunchingMode(mode);
    setLaunchError(null);
    try {
      const res = await apiFetch<
        | {
            launchType?: 'IFRAME_SESSION';
            launchUrl: string;
            sessionRef: string;
          }
        | {
            launchType: 'GAMEDATA365_LIVE_FEED';
            sessionRef: string;
            gameId: string;
            results: CasinoRoundResult[];
            fetchedAt: string;
            notice?: string;
          }
      >('/api/casino/launch', {
        method: 'POST',
        body: JSON.stringify({ gameId: tile.id, mode }),
      });

      if (res.launchType === 'GAMEDATA365_LIVE_FEED') {
        setSelectedGame(null);
        setLiveFeedModal({
          gameId: res.gameId || tile.id,
          gameName: tile.name,
          provider: tile.provider,
          sessionRef: res.sessionRef,
          results:
            Array.isArray(res.results) && res.results.length > 0
              ? res.results
              : tile.recentResults ?? [],
          fetchedAt: res.fetchedAt || new Date().toISOString(),
          notice: res.notice,
          loading: false,
        });
        return;
      }

      const safe = safeHttpsUrl(res.launchUrl);
      if (!safe) {
        setLaunchError('Provider returned an invalid launch URL.');
        return;
      }
      setSelectedGame(null);
      setLaunchSession({
        gameName: tile.name,
        mode,
        launchUrl: safe,
        sessionRef: res.sessionRef,
      });
    } catch (err) {
      setLaunchError(
        err instanceof Error
          ? err.message
          : 'Configure GAMEDATA365_API_KEY or licensed casino aggregator credentials on the server to connect live casino games.'
      );
    } finally {
      setLaunchingMode(null);
    }
  }

  function renderCard(tile: LobbyGameTile, showRank = false, gridMode = false) {
    const isFav = favorites.includes(tile.id);
    return (
      <div
        key={`${tile.id}-${showRank ? 'top' : 'sec'}`}
        onClick={() => {
          setLaunchError(null);
          setSelectedGame(tile);
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setLaunchError(null);
            setSelectedGame(tile);
          }
        }}
        className={`group relative cursor-pointer overflow-hidden rounded-[12px] bg-[#14171D] shadow-[0_2px_8px_rgba(0,0,0,0.12)] transition-transform active:scale-[0.98] ${
          gridMode
            ? 'aspect-[10/11] w-full'
            : 'aspect-[10/11] w-[124px] shrink-0 sm:w-[148px] lg:w-[162px]'
        }`}
      >
        {showRank && tile.topRank && <RankRibbon rank={tile.topRank} />}
        {tile.lastResult && (
          <div className="pointer-events-none absolute left-1.5 top-1.5 z-10 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-black text-emerald-300 backdrop-blur-sm">
            {tile.lastResult}
          </div>
        )}

        <button
          type="button"
          aria-label={isFav ? `Remove ${tile.name} from favorites` : `Add ${tile.name} to favorites`}
          onClick={(e) => toggleFavorite(tile.id, e)}
          className="absolute right-0.5 top-0.5 z-10 flex h-10 w-10 items-center justify-center rounded-full text-white transition-transform active:scale-90"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/35 backdrop-blur-[2px]">
            <Heart
              className={`h-4 w-4 ${
                isFav ? 'fill-[#E41827] text-[#E41827]' : 'text-white'
              }`}
            />
          </span>
        </button>

        <CustomGameCover tile={tile} />
      </div>
    );
  }

  const activeDropdownLabel =
    DROPDOWN_ITEMS.find((i) => i.key === section)?.label ?? 'Home';

  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100vh-7.5rem)] bg-[#F2F3F5] px-3.5 pb-8 pt-3.5 text-[#1A1D21] lg:mx-0 lg:mt-0 lg:rounded-xl lg:px-5 lg:py-5">
      {/* Top Row: Search Input + Mint-Green Home Dropdown */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-[#9CA3AF]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search games"
            aria-label="Search games"
            className="h-11 w-full rounded-[10px] bg-white pl-10 pr-8 text-[14px] font-medium text-[#1A1D21] placeholder-[#6B7280] shadow-[0_1px_2px_rgba(0,0,0,0.04)] outline-none ring-1 ring-transparent focus:ring-[#E41827]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div ref={dropdownRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setDropdownOpen((prev) => !prev)}
            aria-expanded={dropdownOpen}
            className="flex h-11 min-w-[132px] items-center justify-between gap-2 rounded-[10px] bg-[#DCECE2] px-3.5 text-[14px] font-bold text-[#1D3A28] transition-colors hover:bg-[#CFE6D8] sm:min-w-[156px]"
          >
            <span className="flex items-center gap-2 truncate">
              <Home className="h-4.5 w-4.5 shrink-0 fill-[#1E5631] text-[#1E5631]" />
              <span className="truncate">{activeDropdownLabel}</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[#1D3A28] transition-transform ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dropdownOpen && (
            <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-48 overflow-hidden rounded-xl border border-neutral-200 bg-white py-1 shadow-xl">
              {DROPDOWN_ITEMS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSection(item.key);
                    setSelectedProvider(null);
                    setDropdownOpen(false);
                  }}
                  className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                    section === item.key
                      ? 'bg-[#DCECE2] text-[#1D3A28]'
                      : 'text-[#1F2937] hover:bg-neutral-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.key === 'FAVORITES' && favorites.length > 0 && (
                    <span className="font-mono text-[11px] font-bold text-[#E41827]">
                      {favorites.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filtered / Show-All Grid View */}
      {isFiltered ? (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSection('HOME');
                  setSelectedProvider(null);
                  setSearch('');
                }}
                className="flex h-9 items-center gap-1.5 rounded-lg bg-[#DCECE2] px-3 text-xs font-bold text-[#1D3A28] hover:bg-[#CFE6D8]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Home
              </button>
              <h2 className="text-[18px] font-extrabold text-[#1A1D21]">
                {selectedProvider
                  ? PROVIDERS.find((p) => p.id === selectedProvider)?.name || selectedProvider
                  : activeDropdownLabel}
              </h2>
            </div>
            <span className="font-mono text-xs font-semibold text-neutral-500">
              {filteredTiles.length} {filteredTiles.length === 1 ? 'game' : 'games'}
            </span>
          </div>

          {filteredTiles.length === 0 ? (
            <div className="rounded-xl bg-white p-10 text-center shadow-sm">
              <p className="text-sm font-bold text-[#1A1D21]">No matching games found</p>
              <p className="mt-1 text-xs text-neutral-500">
                Try another search term or return to the Games home lobby.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSection('HOME');
                  setSelectedProvider(null);
                  setSearch('');
                }}
                className="mt-3 h-9 rounded-lg bg-[#E41827] px-4 text-xs font-bold text-white"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
              {filteredTiles.map((tile) => renderCard(tile, false, true))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          {/* 1. Top 10 Games in Ghana */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-[19px] font-extrabold tracking-tight text-[#1A1D21]">
                Top 10 Games in Ghana
              </h2>
            </div>
            <div className="no-scrollbar -mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:px-0">
              {top10Games.map((tile) => renderCard(tile, true, false))}
            </div>
          </section>

          {/* 2. Game Providers */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-[19px] font-extrabold tracking-tight text-[#1A1D21]">
                Game Providers
              </h2>
            </div>
            <div className="no-scrollbar -mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1.5 lg:mx-0 lg:px-0">
              {PROVIDERS.map((prov) => (
                <button
                  key={prov.id}
                  type="button"
                  onClick={() => setSelectedProvider(prov.id)}
                  className="flex h-[68px] min-w-[144px] shrink-0 items-center justify-center rounded-[12px] bg-white px-4 shadow-[0_2px_6px_rgba(0,0,0,0.06)] transition-transform hover:ring-2 hover:ring-[#E41827]/40 active:scale-[0.98] sm:min-w-[168px]"
                >
                  <ProviderLogo id={prov.id} />
                </button>
              ))}
            </div>
          </section>

          {/* 3. Crash Games */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-[19px] font-extrabold tracking-tight text-[#1A1D21]">
                Crash Games
              </h2>
              <button
                type="button"
                onClick={() => setSection('CRASH_GAMES')}
                className="rounded-md bg-[#DCECE2] px-3 py-1.5 text-[12px] font-bold text-[#1D3A28] transition-colors hover:bg-[#CFE6D8]"
              >
                Show All
              </button>
            </div>
            <div className="no-scrollbar -mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:px-0">
              {crashGames.map((tile) => renderCard(tile, false, false))}
            </div>
          </section>

          {/* 3b. Live Casino (GameData365 / Live Tables) */}
          {liveCasinoGames.length > 0 && (
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-[19px] font-extrabold tracking-tight text-[#1A1D21]">
                  Live Casino
                </h2>
                <button
                  type="button"
                  onClick={() => setSection('LIVE_CASINO')}
                  className="rounded-md bg-[#DCECE2] px-3 py-1.5 text-[12px] font-bold text-[#1D3A28] transition-colors hover:bg-[#CFE6D8]"
                >
                  Show All
                </button>
              </div>
              <div className="no-scrollbar -mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:px-0">
                {liveCasinoGames.map((tile) => renderCard(tile, false, false))}
              </div>
            </section>
          )}

          {/* 4. Popular */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-[19px] font-extrabold tracking-tight text-[#1A1D21]">
                Popular
              </h2>
              <button
                type="button"
                onClick={() => setSection('POPULAR')}
                className="rounded-md bg-[#DCECE2] px-3 py-1.5 text-[12px] font-bold text-[#1D3A28] transition-colors hover:bg-[#CFE6D8]"
              >
                Show All
              </button>
            </div>
            <div className="no-scrollbar -mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:px-0">
              {popularGames.map((tile) => renderCard(tile, false, false))}
            </div>
          </section>

          {/* 5. Hidden Gems */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-[19px] font-extrabold tracking-tight text-[#1A1D21]">
                Hidden Gems
              </h2>
              <button
                type="button"
                onClick={() => setSection('HIDDEN_GEMS')}
                className="rounded-md bg-[#DCECE2] px-3 py-1.5 text-[12px] font-bold text-[#1D3A28] transition-colors hover:bg-[#CFE6D8]"
              >
                Show All
              </button>
            </div>
            <div className="no-scrollbar -mx-3.5 flex gap-2.5 overflow-x-auto px-3.5 pb-1 lg:mx-0 lg:px-0">
              {hiddenGems.map((tile) => renderCard(tile, false, false))}
            </div>
          </section>
        </div>
      )}

      {/* Selected Game Launch Sheet */}
      {selectedGame && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setSelectedGame(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-t-2xl bg-white text-[#1A1D21] shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative flex items-center gap-3.5 bg-[#0B0D10] p-4 text-white">
              <div className="h-18 w-18 shrink-0 overflow-hidden rounded-xl">
                <CustomGameCover tile={selectedGame} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate font-display text-xl font-black uppercase tracking-wide">
                  {selectedGame.name}
                </h3>
                <p className="mt-0.5 text-xs text-neutral-300">
                  {selectedGame.provider}
                  {selectedGame.rtpPercent ? ` · RTP ${selectedGame.rtpPercent.toFixed(1)}%` : ''}
                </p>
                <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {apiData?.providerMode === 'BOTH'
                    ? 'GameData365 + Casino Aggregator Connected'
                    : apiData?.gamedata365Configured
                      ? 'GameData365 Live Feed Connected'
                      : apiData?.configured
                        ? 'Licensed Aggregator Connected'
                        : 'Awaiting GameData365 / Aggregator API Key'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGame(null)}
                aria-label="Close game details"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4">
              {selectedGame.recentResults && selectedGame.recentResults.length > 0 && (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-500">
                    Latest GameData365 Outcomes
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedGame.recentResults.slice(0, 8).map((r) => (
                      <span
                        key={r.roundId}
                        className="rounded-md bg-[#0B0D10] px-2 py-1 font-mono text-[11px] font-bold text-emerald-300"
                      >
                        {r.outcome}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {launchError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E41827]" />
                  <span>{launchError}</span>
                </div>
              )}

              {!apiData?.configured && !launchError && (
                <p className="rounded-lg bg-neutral-100 p-3 text-xs leading-relaxed text-neutral-600">
                  Add your <span className="font-mono font-semibold">GAMEDATA365_API_KEY</span> from{' '}
                  <span className="font-semibold">gamedata365.com</span> in server environment
                  variables to stream live casino tables and results, or connect a licensed casino
                  aggregator for embedded game sessions.
                </p>
              )}

              <div className="flex gap-2.5">
                {selectedGame.supportsDemo && (
                  <button
                    type="button"
                    disabled={launchingMode !== null}
                    onClick={() => void handleLaunchGame(selectedGame, 'DEMO')}
                    className="h-11 flex-1 rounded-xl border border-neutral-300 bg-white text-xs font-bold text-[#1A1D21] hover:border-[#0B0D10] disabled:opacity-50"
                  >
                    {launchingMode === 'DEMO'
                      ? 'Connecting...'
                      : apiData?.gamedata365Configured && !apiData?.aggregatorConfigured
                        ? 'Live Feed'
                        : 'Try Demo'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={launchingMode !== null}
                  onClick={() => void handleLaunchGame(selectedGame, 'REAL')}
                  className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E41827] text-xs font-black uppercase tracking-wide text-white hover:bg-[#C81220] disabled:opacity-50"
                >
                  <Play className="h-4 w-4 fill-white" />
                  {launchingMode === 'REAL'
                    ? 'Launching...'
                    : user
                      ? apiData?.gamedata365Configured && !apiData?.aggregatorConfigured
                        ? 'Open Live Table'
                        : 'Play Now'
                      : 'Sign In to Play'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GameData365 Live Table & Results Modal */}
      {liveFeedModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setLiveFeedModal(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white text-[#1A1D21] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-[#0B0D10] px-5 py-4 text-white">
              <div className="min-w-0">
                <h3 className="truncate font-display text-xl font-black uppercase">
                  {liveFeedModal.gameName}
                </h3>
                <p className="text-[11px] text-emerald-400">
                  {liveFeedModal.provider} · GameData365 Live Feed · Ref {liveFeedModal.sessionRef}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshLiveFeedModal(liveFeedModal.gameId)}
                  disabled={liveFeedModal.loading}
                  aria-label="Refresh live feed"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${liveFeedModal.loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setLiveFeedModal(null)}
                  aria-label="Close live feed"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-4 p-5">
              {liveFeedModal.results.length > 0 ? (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                      Recent Live Round Results
                    </span>
                    <span className="font-mono text-[11px] text-neutral-400">
                      Updated {new Date(liveFeedModal.fetchedAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="grid max-h-60 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                    {liveFeedModal.results.map((r) => (
                      <div
                        key={r.roundId}
                        className="rounded-lg border border-neutral-200 bg-neutral-50 p-2 text-center"
                      >
                        <div className="font-mono text-sm font-black text-[#0B0D10]">
                          {r.outcome}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-neutral-500">
                          {new Date(r.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-center text-xs text-neutral-600">
                  Waiting for incoming round outcomes from GameData365 for this game.
                </div>
              )}

              {liveFeedModal.notice && (
                <p className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                  {liveFeedModal.notice}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setLiveFeedModal(null)}
                  className="h-9 rounded-lg bg-[#0B0D10] px-4 text-xs font-bold text-white hover:bg-neutral-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verified HTTPS Session Modal */}
      {launchSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 text-[#1A1D21] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-bold">{launchSession.gameName}</h3>
              <button
                type="button"
                onClick={() => setLaunchSession(null)}
                aria-label="Close launch modal"
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-neutral-600">
              Session <span className="font-mono font-semibold">{launchSession.sessionRef}</span> (
              {launchSession.mode} mode) is ready via your verified HTTPS game provider.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLaunchSession(null)}
                className="h-9 rounded-lg border border-neutral-300 px-4 text-xs font-semibold"
              >
                Close
              </button>
              <a
                href={launchSession.launchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E41827] px-4 text-xs font-semibold text-white hover:bg-[#C81220]"
              >
                Open Game Session
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
