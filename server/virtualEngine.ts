import type {
  AppStoreData,
  FixtureRecord,
  LeagueRecord,
  TeamRecord,
} from './types.ts';

export const VIRTUAL_GAMES_PER_ROUND = 50;
export const VIRTUAL_ROUND_MINUTES = 90;
export const VIRTUAL_ROUND_DURATION_MS = VIRTUAL_ROUND_MINUTES * 60_000;
const ROUND_EPOCH_OFFSET = 320_000;

export interface VirtualRoundMeta {
  cycleIndex: number;
  roundNumber: number;
  startedAt: string;
  endsAt: string;
  elapsedSeconds: number;
  remainingSeconds: number;
  currentMinute: number;
  phase: 'FIRST_HALF' | 'HALF_TIME' | 'SECOND_HALF';
  totalGames: number;
  nextRoundNumber: number;
}

export const VIRTUAL_LEAGUES: LeagueRecord[] = [
  {
    id: 'vfl-premier',
    provider: 'CATALOG',
    name: 'Strike Virtual Premier',
    country: 'Ghana Virtual',
    category: 'VIRTUAL',
    badgeCode: 'SVP',
    accentColor: '#E41827',
    priority: 1,
  },
  {
    id: 'vfl-euro',
    provider: 'CATALOG',
    name: 'Euro Virtual Super League',
    country: 'Europe Virtual',
    category: 'VIRTUAL',
    badgeCode: 'EVS',
    accentColor: '#2563EB',
    priority: 2,
  },
  {
    id: 'vfl-afro',
    provider: 'CATALOG',
    name: 'Afro Virtual Champions',
    country: 'Africa Virtual',
    category: 'VIRTUAL',
    badgeCode: 'AVC',
    accentColor: '#0D9737',
    priority: 3,
  },
  {
    id: 'vfl-americas',
    provider: 'CATALOG',
    name: 'Americas Virtual Cup',
    country: 'Americas Virtual',
    category: 'VIRTUAL',
    badgeCode: 'AMV',
    accentColor: '#D97706',
    priority: 4,
  },
  {
    id: 'vfl-asia',
    provider: 'CATALOG',
    name: 'Asia-Pacific Virtual Pro',
    country: 'Asia Virtual',
    category: 'VIRTUAL',
    badgeCode: 'APV',
    accentColor: '#7C3AED',
    priority: 5,
  },
];

interface VirtualClubSeed {
  id: string;
  divisionId: string;
  name: string;
  shortName: string;
  country: string;
  stadium: string;
  primaryColor: string;
  secondaryColor: string;
  rating: number;
  avgGoalsScored: number;
  avgGoalsConceded: number;
  recentForm: string;
}

/**
 * 100 completely unique virtual football clubs (20 per division x 5 divisions = 50 simultaneous matches).
 * No club ever appears twice in the same 50-game round.
 */
const VIRTUAL_CLUB_SEEDS: VirtualClubSeed[] = [
  // Division 1: Strike Virtual Premier (20 unique clubs -> 10 games)
  { id: 'vt_001', divisionId: 'vfl-premier', name: 'Accra Titans FC', shortName: 'ACT', country: 'Ghana Virtual', stadium: 'Osu Arena', primaryColor: '#DC2626', secondaryColor: '#111827', rating: 1710, avgGoalsScored: 1.92, avgGoalsConceded: 1.02, recentForm: 'WWDWW' },
  { id: 'vt_002', divisionId: 'vfl-premier', name: 'Kumasi Royals', shortName: 'KMR', country: 'Ghana Virtual', stadium: 'Ashanti Bowl', primaryColor: '#B91C1C', secondaryColor: '#FACC15', rating: 1695, avgGoalsScored: 1.85, avgGoalsConceded: 1.08, recentForm: 'WDWWL' },
  { id: 'vt_003', divisionId: 'vfl-premier', name: 'Takoradi Harbor', shortName: 'TKH', country: 'Ghana Virtual', stadium: 'West Port Park', primaryColor: '#0284C7', secondaryColor: '#F8FAFC', rating: 1640, avgGoalsScored: 1.64, avgGoalsConceded: 1.15, recentForm: 'WLDWW' },
  { id: 'vt_004', divisionId: 'vfl-premier', name: 'Tamale Falcons', shortName: 'TMF', country: 'Ghana Virtual', stadium: 'Savanna Field', primaryColor: '#16A34A', secondaryColor: '#111827', rating: 1625, avgGoalsScored: 1.58, avgGoalsConceded: 1.18, recentForm: 'DWWLD' },
  { id: 'vt_005', divisionId: 'vfl-premier', name: 'Tema Anchors', shortName: 'TMA', country: 'Ghana Virtual', stadium: 'Meridian Stadium', primaryColor: '#1D4ED8', secondaryColor: '#EAB308', rating: 1655, avgGoalsScored: 1.71, avgGoalsConceded: 1.11, recentForm: 'WWLDW' },
  { id: 'vt_006', divisionId: 'vfl-premier', name: 'Cape Coast Mariners', shortName: 'CCM', country: 'Ghana Virtual', stadium: 'Castle Grounds', primaryColor: '#0EA5E9', secondaryColor: '#0F172A', rating: 1612, avgGoalsScored: 1.52, avgGoalsConceded: 1.24, recentForm: 'LWWDL' },
  { id: 'vt_007', divisionId: 'vfl-premier', name: 'Sunyani Strikers', shortName: 'SNS', country: 'Ghana Virtual', stadium: 'Bono Dome', primaryColor: '#EA580C', secondaryColor: '#FFFFFF', rating: 1600, avgGoalsScored: 1.66, avgGoalsConceded: 1.32, recentForm: 'WLLWW' },
  { id: 'vt_008', divisionId: 'vfl-premier', name: 'Ho Thunder SC', shortName: 'HOT', country: 'Ghana Virtual', stadium: 'Volta Ridge Park', primaryColor: '#7C3AED', secondaryColor: '#FDE047', rating: 1588, avgGoalsScored: 1.49, avgGoalsConceded: 1.27, recentForm: 'DLWDW' },
  { id: 'vt_009', divisionId: 'vfl-premier', name: 'Obuasi Goldstars', shortName: 'OBG', country: 'Ghana Virtual', stadium: 'Gold Reef Arena', primaryColor: '#CA8A04', secondaryColor: '#18181B', rating: 1672, avgGoalsScored: 1.79, avgGoalsConceded: 1.06, recentForm: 'WWWDL' },
  { id: 'vt_010', divisionId: 'vfl-premier', name: 'Koforidua Kings', shortName: 'KFK', country: 'Ghana Virtual', stadium: 'Eastern Crown Park', primaryColor: '#991B1B', secondaryColor: '#F8FAFC', rating: 1618, avgGoalsScored: 1.56, avgGoalsConceded: 1.19, recentForm: 'WDLWD' },
  { id: 'vt_011', divisionId: 'vfl-premier', name: 'Bolga Savanna', shortName: 'BLG', country: 'Ghana Virtual', stadium: 'Upper East Pitch', primaryColor: '#D97706', secondaryColor: '#0F172A', rating: 1560, avgGoalsScored: 1.38, avgGoalsConceded: 1.36, recentForm: 'LDLWD' },
  { id: 'vt_012', divisionId: 'vfl-premier', name: 'Wa Frontier FC', shortName: 'WAF', country: 'Ghana Virtual', stadium: 'Northern Gate Stadium', primaryColor: '#15803D', secondaryColor: '#F8FAFC', rating: 1574, avgGoalsScored: 1.44, avgGoalsConceded: 1.29, recentForm: 'DDWLW' },
  { id: 'vt_013', divisionId: 'vfl-premier', name: 'Techiman Arrows', shortName: 'TCA', country: 'Ghana Virtual', stadium: 'Market Square Park', primaryColor: '#E11D48', secondaryColor: '#FFFFFF', rating: 1592, avgGoalsScored: 1.61, avgGoalsConceded: 1.34, recentForm: 'WLWDL' },
  { id: 'vt_014', divisionId: 'vfl-premier', name: 'Nkawkaw Ridge', shortName: 'NKR', country: 'Ghana Virtual', stadium: 'Kwahu Heights', primaryColor: '#059669', secondaryColor: '#FACC15', rating: 1554, avgGoalsScored: 1.35, avgGoalsConceded: 1.41, recentForm: 'LLDWW' },
  { id: 'vt_015', divisionId: 'vfl-premier', name: 'Swedru Blazers', shortName: 'SWB', country: 'Ghana Virtual', stadium: 'Central Fire Arena', primaryColor: '#F97316', secondaryColor: '#111827', rating: 1605, avgGoalsScored: 1.68, avgGoalsConceded: 1.30, recentForm: 'WDWLL' },
  { id: 'vt_016', divisionId: 'vfl-premier', name: 'Winneba Tides', shortName: 'WNT', country: 'Ghana Virtual', stadium: 'Atlantic Breeze Park', primaryColor: '#0369A1', secondaryColor: '#FFFFFF', rating: 1580, avgGoalsScored: 1.47, avgGoalsConceded: 1.25, recentForm: 'DWLDD' },
  { id: 'vt_017', divisionId: 'vfl-premier', name: 'Elmina Bastion', shortName: 'ELB', country: 'Ghana Virtual', stadium: 'Fortress Field', primaryColor: '#334155', secondaryColor: '#F59E0B', rating: 1630, avgGoalsScored: 1.54, avgGoalsConceded: 1.09, recentForm: 'WDDWW' },
  { id: 'vt_018', divisionId: 'vfl-premier', name: 'Berekum Crown', shortName: 'BKC', country: 'Ghana Virtual', stadium: 'Golden City Grounds', primaryColor: '#EAB308', secondaryColor: '#1E293B', rating: 1648, avgGoalsScored: 1.74, avgGoalsConceded: 1.16, recentForm: 'WWLWD' },
  { id: 'vt_019', divisionId: 'vfl-premier', name: 'Tarkwa Miners', shortName: 'TKM', country: 'Ghana Virtual', stadium: 'Deep Shaft Stadium', primaryColor: '#4338CA', secondaryColor: '#FACC15', rating: 1662, avgGoalsScored: 1.77, avgGoalsConceded: 1.12, recentForm: 'WDWWW' },
  { id: 'vt_020', divisionId: 'vfl-premier', name: 'Axim Storm SC', shortName: 'AXS', country: 'Ghana Virtual', stadium: 'Coastline Arena', primaryColor: '#0D9488', secondaryColor: '#FFFFFF', rating: 1568, avgGoalsScored: 1.43, avgGoalsConceded: 1.38, recentForm: 'LWDLL' },

  // Division 2: Euro Virtual Super League (20 unique clubs -> 10 games)
  { id: 'vt_021', divisionId: 'vfl-euro', name: 'Nordic Wolves', shortName: 'NWF', country: 'Europe Virtual', stadium: 'Fjord Dome', primaryColor: '#1E40AF', secondaryColor: '#F8FAFC', rating: 1840, avgGoalsScored: 2.08, avgGoalsConceded: 0.98, recentForm: 'WWWDW' },
  { id: 'vt_022', divisionId: 'vfl-euro', name: 'Alps United', shortName: 'ALU', country: 'Europe Virtual', stadium: 'Glacier Arena', primaryColor: '#DC2626', secondaryColor: '#FFFFFF', rating: 1815, avgGoalsScored: 1.94, avgGoalsConceded: 1.04, recentForm: 'WWDWL' },
  { id: 'vt_023', divisionId: 'vfl-euro', name: 'Iberia Solaris', shortName: 'IBS', country: 'Europe Virtual', stadium: 'Estadio Sol', primaryColor: '#EA580C', secondaryColor: '#18181B', rating: 1865, avgGoalsScored: 2.21, avgGoalsConceded: 0.96, recentForm: 'WWWWW' },
  { id: 'vt_024', divisionId: 'vfl-euro', name: 'Rhine Athletic', shortName: 'RHA', country: 'Europe Virtual', stadium: 'Riverbank Park', primaryColor: '#B91C1C', secondaryColor: '#FACC15', rating: 1825, avgGoalsScored: 2.02, avgGoalsConceded: 1.09, recentForm: 'WDWWL' },
  { id: 'vt_025', divisionId: 'vfl-euro', name: 'Thames Vanguard', shortName: 'THV', country: 'Europe Virtual', stadium: 'Crown Wharf Arena', primaryColor: '#1D4ED8', secondaryColor: '#FFFFFF', rating: 1852, avgGoalsScored: 2.15, avgGoalsConceded: 0.94, recentForm: 'WWWDL' },
  { id: 'vt_026', divisionId: 'vfl-euro', name: 'Venice Gondolas', shortName: 'VNG', country: 'Europe Virtual', stadium: 'Lagoon Stadium', primaryColor: '#0F766E', secondaryColor: '#F59E0B', rating: 1765, avgGoalsScored: 1.72, avgGoalsConceded: 1.18, recentForm: 'DWLWW' },
  { id: 'vt_027', divisionId: 'vfl-euro', name: 'Balkan Eagles', shortName: 'BKE', country: 'Europe Virtual', stadium: 'Iron Peak Arena', primaryColor: '#991B1B', secondaryColor: '#09090B', rating: 1780, avgGoalsScored: 1.81, avgGoalsConceded: 1.16, recentForm: 'WLWDW' },
  { id: 'vt_028', divisionId: 'vfl-euro', name: 'Celtic Crest', shortName: 'CLC', country: 'Europe Virtual', stadium: 'Emerald Park', primaryColor: '#15803D', secondaryColor: '#FFFFFF', rating: 1795, avgGoalsScored: 1.89, avgGoalsConceded: 1.12, recentForm: 'WWDLD' },
  { id: 'vt_029', divisionId: 'vfl-euro', name: 'Valletta Knights', shortName: 'VLK', country: 'Europe Virtual', stadium: 'Grand Harbor Ground', primaryColor: '#BE123C', secondaryColor: '#F8FAFC', rating: 1715, avgGoalsScored: 1.54, avgGoalsConceded: 1.29, recentForm: 'LDLWW' },
  { id: 'vt_030', divisionId: 'vfl-euro', name: 'Danube Sporting', shortName: 'DNS', country: 'Europe Virtual', stadium: 'Bridge Arena', primaryColor: '#0284C7', secondaryColor: '#0F172A', rating: 1772, avgGoalsScored: 1.76, avgGoalsConceded: 1.15, recentForm: 'DWWDL' },
  { id: 'vt_031', divisionId: 'vfl-euro', name: 'Pyrenees FC', shortName: 'PYR', country: 'Europe Virtual', stadium: 'Summit Field', primaryColor: '#7C2D12', secondaryColor: '#FACC15', rating: 1758, avgGoalsScored: 1.69, avgGoalsConceded: 1.21, recentForm: 'LWDWW' },
  { id: 'vt_032', divisionId: 'vfl-euro', name: 'Baltic Rovers', shortName: 'BLR', country: 'Europe Virtual', stadium: 'Amber Coast Park', primaryColor: '#0369A1', secondaryColor: '#FDE047', rating: 1732, avgGoalsScored: 1.61, avgGoalsConceded: 1.27, recentForm: 'WLLDW' },
  { id: 'vt_033', divisionId: 'vfl-euro', name: 'Adriatic Wave', shortName: 'ADW', country: 'Europe Virtual', stadium: 'Blue Coast Stadium', primaryColor: '#0EA5E9', secondaryColor: '#FFFFFF', rating: 1748, avgGoalsScored: 1.67, avgGoalsConceded: 1.22, recentForm: 'DDWLW' },
  { id: 'vt_034', divisionId: 'vfl-euro', name: 'Flanders Lions', shortName: 'FLL', country: 'Europe Virtual', stadium: 'Guildhall Arena', primaryColor: '#CA8A04', secondaryColor: '#111827', rating: 1804, avgGoalsScored: 1.91, avgGoalsConceded: 1.11, recentForm: 'WDWWD' },
  { id: 'vt_035', divisionId: 'vfl-euro', name: 'Bohemia Stars', shortName: 'BHS', country: 'Europe Virtual', stadium: 'Old Town Grounds', primaryColor: '#DC2626', secondaryColor: '#1E3A8A', rating: 1788, avgGoalsScored: 1.83, avgGoalsConceded: 1.14, recentForm: 'WWLDW' },
  { id: 'vt_036', divisionId: 'vfl-euro', name: 'Lombardy Red', shortName: 'LMR', country: 'Europe Virtual', stadium: 'San Pietro Arena', primaryColor: '#B91C1C', secondaryColor: '#111827', rating: 1836, avgGoalsScored: 2.05, avgGoalsConceded: 0.99, recentForm: 'WWDWW' },
  { id: 'vt_037', divisionId: 'vfl-euro', name: 'Catalan Horizon', shortName: 'CTH', country: 'Europe Virtual', stadium: 'Estadi Blau', primaryColor: '#1E3A8A', secondaryColor: '#DC2626', rating: 1858, avgGoalsScored: 2.24, avgGoalsConceded: 1.03, recentForm: 'WWLWW' },
  { id: 'vt_038', divisionId: 'vfl-euro', name: 'Lisbon Mariners', shortName: 'LSM', country: 'Europe Virtual', stadium: 'Tagus Stadium', primaryColor: '#16A34A', secondaryColor: '#F8FAFC', rating: 1810, avgGoalsScored: 1.96, avgGoalsConceded: 1.07, recentForm: 'WDWWW' },
  { id: 'vt_039', divisionId: 'vfl-euro', name: 'Helvetia Peak', shortName: 'HVP', country: 'Europe Virtual', stadium: 'Alpine Bowl', primaryColor: '#EF4444', secondaryColor: '#FFFFFF', rating: 1740, avgGoalsScored: 1.63, avgGoalsConceded: 1.24, recentForm: 'LDWDL' },
  { id: 'vt_040', divisionId: 'vfl-euro', name: 'Athens Olympians', shortName: 'ATO', country: 'Europe Virtual', stadium: 'Aegean Park', primaryColor: '#2563EB', secondaryColor: '#FFFFFF', rating: 1790, avgGoalsScored: 1.86, avgGoalsConceded: 1.13, recentForm: 'WLDWW' },

  // Division 3: Afro Virtual Champions (20 unique clubs -> 10 games)
  { id: 'vt_041', divisionId: 'vfl-afro', name: 'Sahara Nomads', shortName: 'SHN', country: 'Africa Virtual', stadium: 'Dune Fortress', primaryColor: '#D97706', secondaryColor: '#18181B', rating: 1690, avgGoalsScored: 1.78, avgGoalsConceded: 1.08, recentForm: 'WWDWL' },
  { id: 'vt_042', divisionId: 'vfl-afro', name: 'Nile Pharaohs', shortName: 'NLP', country: 'Africa Virtual', stadium: 'Delta Stadium', primaryColor: '#DC2626', secondaryColor: '#FACC15', rating: 1745, avgGoalsScored: 1.98, avgGoalsConceded: 0.96, recentForm: 'WWWWW' },
  { id: 'vt_043', divisionId: 'vfl-afro', name: 'Lagos Lagoon FC', shortName: 'LGL', country: 'Africa Virtual', stadium: 'Victoria Island Park', primaryColor: '#16A34A', secondaryColor: '#FFFFFF', rating: 1720, avgGoalsScored: 1.91, avgGoalsConceded: 1.09, recentForm: 'WDWWL' },
  { id: 'vt_044', divisionId: 'vfl-afro', name: 'Nairobi Highlands', shortName: 'NRH', country: 'Africa Virtual', stadium: 'Rift Valley Arena', primaryColor: '#B91C1C', secondaryColor: '#16A34A', rating: 1660, avgGoalsScored: 1.65, avgGoalsConceded: 1.18, recentForm: 'WLDWW' },
  { id: 'vt_045', divisionId: 'vfl-afro', name: 'Kigali Hills', shortName: 'KGH', country: 'Africa Virtual', stadium: 'Thousand Hills Field', primaryColor: '#0284C7', secondaryColor: '#FACC15', rating: 1642, avgGoalsScored: 1.59, avgGoalsConceded: 1.21, recentForm: 'DWWLD' },
  { id: 'vt_046', divisionId: 'vfl-afro', name: 'Dakar Lions', shortName: 'DKL', country: 'Africa Virtual', stadium: 'Teranga Bowl', primaryColor: '#15803D', secondaryColor: '#EAB308', rating: 1730, avgGoalsScored: 1.93, avgGoalsConceded: 1.01, recentForm: 'WWWDL' },
  { id: 'vt_047', divisionId: 'vfl-afro', name: 'Abidjan Ivory', shortName: 'ABI', country: 'Africa Virtual', stadium: 'Ebrie Arena', primaryColor: '#EA580C', secondaryColor: '#16A34A', rating: 1715, avgGoalsScored: 1.87, avgGoalsConceded: 1.06, recentForm: 'WWDWD' },
  { id: 'vt_048', divisionId: 'vfl-afro', name: 'Kano Pillars V', shortName: 'KPV', country: 'Africa Virtual', stadium: 'Sahel Park', primaryColor: '#CA8A04', secondaryColor: '#0F172A', rating: 1655, avgGoalsScored: 1.68, avgGoalsConceded: 1.22, recentForm: 'WLWDL' },
  { id: 'vt_049', divisionId: 'vfl-afro', name: 'Lusaka Copper', shortName: 'LSC', country: 'Africa Virtual', stadium: 'Copperbelt Dome', primaryColor: '#C2410C', secondaryColor: '#FFFFFF', rating: 1648, avgGoalsScored: 1.62, avgGoalsConceded: 1.19, recentForm: 'DDWLW' },
  { id: 'vt_050', divisionId: 'vfl-afro', name: 'Harare Dynamos V', shortName: 'HDV', country: 'Africa Virtual', stadium: 'Sunshine Grounds', primaryColor: '#1D4ED8', secondaryColor: '#FFFFFF', rating: 1632, avgGoalsScored: 1.56, avgGoalsConceded: 1.25, recentForm: 'LWWDL' },
  { id: 'vt_051', divisionId: 'vfl-afro', name: 'Kampala Cranes V', shortName: 'KCV', country: 'Africa Virtual', stadium: 'Lakefront Arena', primaryColor: '#DC2626', secondaryColor: '#FDE047', rating: 1638, avgGoalsScored: 1.58, avgGoalsConceded: 1.23, recentForm: 'DLWDW' },
  { id: 'vt_052', divisionId: 'vfl-afro', name: 'Casablanca Atlas', shortName: 'CBA', country: 'Africa Virtual', stadium: 'Atlas Peak Stadium', primaryColor: '#991B1B', secondaryColor: '#15803D', rating: 1752, avgGoalsScored: 2.01, avgGoalsConceded: 0.94, recentForm: 'WWDWW' },
  { id: 'vt_053', divisionId: 'vfl-afro', name: 'Tunis Carthage', shortName: 'TNC', country: 'Africa Virtual', stadium: 'Mediterranean Bowl', primaryColor: '#E11D48', secondaryColor: '#FFFFFF', rating: 1725, avgGoalsScored: 1.88, avgGoalsConceded: 1.02, recentForm: 'WWLDW' },
  { id: 'vt_054', divisionId: 'vfl-afro', name: 'Algiers Crescent', shortName: 'ALC', country: 'Africa Virtual', stadium: 'Casbah Field', primaryColor: '#059669', secondaryColor: '#FFFFFF', rating: 1710, avgGoalsScored: 1.84, avgGoalsConceded: 1.05, recentForm: 'WDWWD' },
  { id: 'vt_055', divisionId: 'vfl-afro', name: 'Maputo Coast', shortName: 'MPC', country: 'Africa Virtual', stadium: 'Indian Bay Park', primaryColor: '#0D9488', secondaryColor: '#FACC15', rating: 1610, avgGoalsScored: 1.49, avgGoalsConceded: 1.31, recentForm: 'LWDLL' },
  { id: 'vt_056', divisionId: 'vfl-afro', name: 'Windhoek Desert', shortName: 'WHD', country: 'Africa Virtual', stadium: 'Namib Arena', primaryColor: '#1E40AF', secondaryColor: '#DC2626', rating: 1598, avgGoalsScored: 1.45, avgGoalsConceded: 1.34, recentForm: 'LLDWW' },
  { id: 'vt_057', divisionId: 'vfl-afro', name: 'Gaborone Diamonds', shortName: 'GBD', country: 'Africa Virtual', stadium: 'Kalahari Grounds', primaryColor: '#38BDF8', secondaryColor: '#111827', rating: 1622, avgGoalsScored: 1.53, avgGoalsConceded: 1.26, recentForm: 'DWLDD' },
  { id: 'vt_058', divisionId: 'vfl-afro', name: 'Bamako Eagles V', shortName: 'BMV', country: 'Africa Virtual', stadium: 'Niger Bend Park', primaryColor: '#16A34A', secondaryColor: '#DC2626', rating: 1678, avgGoalsScored: 1.74, avgGoalsConceded: 1.13, recentForm: 'WWDLD' },
  { id: 'vt_059', divisionId: 'vfl-afro', name: 'Conakry Rapids', shortName: 'CNR', country: 'Africa Virtual', stadium: 'Kaloum Stadium', primaryColor: '#EF4444', secondaryColor: '#FACC15', rating: 1650, avgGoalsScored: 1.66, avgGoalsConceded: 1.20, recentForm: 'WLWLD' },
  { id: 'vt_060', divisionId: 'vfl-afro', name: 'Freetown Harbor', shortName: 'FTH', country: 'Africa Virtual', stadium: 'Peninsula Pitch', primaryColor: '#0284C7', secondaryColor: '#16A34A', rating: 1618, avgGoalsScored: 1.52, avgGoalsConceded: 1.28, recentForm: 'LDLWD' },

  // Division 4: Americas Virtual Cup (20 unique clubs -> 10 games)
  { id: 'vt_061', divisionId: 'vfl-americas', name: 'Rio Samba FC', shortName: 'RSB', country: 'Americas Virtual', stadium: 'Copacabana Bowl', primaryColor: '#FACC15', secondaryColor: '#15803D', rating: 1830, avgGoalsScored: 2.16, avgGoalsConceded: 1.04, recentForm: 'WWWDW' },
  { id: 'vt_062', divisionId: 'vfl-americas', name: 'Andes Condors', shortName: 'ANC', country: 'Americas Virtual', stadium: 'Highland Sky Park', primaryColor: '#1D4ED8', secondaryColor: '#F8FAFC', rating: 1768, avgGoalsScored: 1.79, avgGoalsConceded: 1.14, recentForm: 'WDWWL' },
  { id: 'vt_063', divisionId: 'vfl-americas', name: 'Pampas Gauchos', shortName: 'PMG', country: 'Americas Virtual', stadium: 'Estadio Plata', primaryColor: '#38BDF8', secondaryColor: '#FFFFFF', rating: 1820, avgGoalsScored: 2.09, avgGoalsConceded: 1.01, recentForm: 'WWDWW' },
  { id: 'vt_064', divisionId: 'vfl-americas', name: 'Aztec Eagles', shortName: 'AZE', country: 'Americas Virtual', stadium: 'Sol Valley Stadium', primaryColor: '#15803D', secondaryColor: '#DC2626', rating: 1785, avgGoalsScored: 1.88, avgGoalsConceded: 1.12, recentForm: 'WWLDW' },
  { id: 'vt_065', divisionId: 'vfl-americas', name: 'Pacific Clippers', shortName: 'PCC', country: 'Americas Virtual', stadium: 'Sunset Pier Arena', primaryColor: '#0EA5E9', secondaryColor: '#0F172A', rating: 1742, avgGoalsScored: 1.72, avgGoalsConceded: 1.21, recentForm: 'WLDWW' },
  { id: 'vt_066', divisionId: 'vfl-americas', name: 'Bayou Pelicans', shortName: 'BYP', country: 'Americas Virtual', stadium: 'Delta Crescent Dome', primaryColor: '#7C3AED', secondaryColor: '#FACC15', rating: 1712, avgGoalsScored: 1.61, avgGoalsConceded: 1.26, recentForm: 'DWLWD' },
  { id: 'vt_067', divisionId: 'vfl-americas', name: 'Cascadia Pines', shortName: 'CSP', country: 'Americas Virtual', stadium: 'Evergreen Field', primaryColor: '#059669', secondaryColor: '#09090B', rating: 1756, avgGoalsScored: 1.75, avgGoalsConceded: 1.16, recentForm: 'WDWLD' },
  { id: 'vt_068', divisionId: 'vfl-americas', name: 'Patagonia Frost', shortName: 'PTF', country: 'Americas Virtual', stadium: 'South Wind Arena', primaryColor: '#0369A1', secondaryColor: '#E2E8F0', rating: 1724, avgGoalsScored: 1.64, avgGoalsConceded: 1.20, recentForm: 'DDWLW' },
  { id: 'vt_069', divisionId: 'vfl-americas', name: 'Caribe Hurricanes', shortName: 'CBH', country: 'Americas Virtual', stadium: 'Coral Reef Park', primaryColor: '#0D9488', secondaryColor: '#F97316', rating: 1698, avgGoalsScored: 1.69, avgGoalsConceded: 1.34, recentForm: 'WLLWW' },
  { id: 'vt_070', divisionId: 'vfl-americas', name: 'Bogota Emerald', shortName: 'BGE', country: 'Americas Virtual', stadium: 'Altiplano Stadium', primaryColor: '#16A34A', secondaryColor: '#FACC15', rating: 1775, avgGoalsScored: 1.84, avgGoalsConceded: 1.13, recentForm: 'WWWDL' },
  { id: 'vt_071', divisionId: 'vfl-americas', name: 'Lima Inca FC', shortName: 'LMI', country: 'Americas Virtual', stadium: 'Pacific Rim Park', primaryColor: '#DC2626', secondaryColor: '#FFFFFF', rating: 1735, avgGoalsScored: 1.67, avgGoalsConceded: 1.19, recentForm: 'LWWDL' },
  { id: 'vt_072', divisionId: 'vfl-americas', name: 'Santiago Peaks', shortName: 'STP', country: 'Americas Virtual', stadium: 'Cordillera Dome', primaryColor: '#B91C1C', secondaryColor: '#1E3A8A', rating: 1760, avgGoalsScored: 1.77, avgGoalsConceded: 1.15, recentForm: 'WDLWW' },
  { id: 'vt_073', divisionId: 'vfl-americas', name: 'Montevideo Celeste', shortName: 'MVC', country: 'Americas Virtual', stadium: 'Centenario V', primaryColor: '#38BDF8', secondaryColor: '#0F172A', rating: 1798, avgGoalsScored: 1.92, avgGoalsConceded: 1.05, recentForm: 'WWDWD' },
  { id: 'vt_074', divisionId: 'vfl-americas', name: 'Havana Sol', shortName: 'HVS', country: 'Americas Virtual', stadium: 'Malecon Grounds', primaryColor: '#EA580C', secondaryColor: '#FDE047', rating: 1680, avgGoalsScored: 1.56, avgGoalsConceded: 1.32, recentForm: 'LDLWD' },
  { id: 'vt_075', divisionId: 'vfl-americas', name: 'Toronto Maple V', shortName: 'TMV', country: 'Americas Virtual', stadium: 'Lakeshore Arena', primaryColor: '#E11D48', secondaryColor: '#FFFFFF', rating: 1748, avgGoalsScored: 1.74, avgGoalsConceded: 1.18, recentForm: 'WLWDW' },
  { id: 'vt_076', divisionId: 'vfl-americas', name: 'Austin Outlaws', shortName: 'AUO', country: 'Americas Virtual', stadium: 'Lone Star Field', primaryColor: '#16A34A', secondaryColor: '#111827', rating: 1730, avgGoalsScored: 1.71, avgGoalsConceded: 1.24, recentForm: 'WDLLW' },
  { id: 'vt_077', divisionId: 'vfl-americas', name: 'Miami Tropics', shortName: 'MTP', country: 'Americas Virtual', stadium: 'Biscayne Stadium', primaryColor: '#EC4899', secondaryColor: '#111827', rating: 1792, avgGoalsScored: 2.02, avgGoalsConceded: 1.17, recentForm: 'WWLWW' },
  { id: 'vt_078', divisionId: 'vfl-americas', name: 'Denver Summit', shortName: 'DVS', country: 'Americas Virtual', stadium: 'Mile High Pitch', primaryColor: '#7F1D1D', secondaryColor: '#38BDF8', rating: 1718, avgGoalsScored: 1.63, avgGoalsConceded: 1.25, recentForm: 'DLWDD' },
  { id: 'vt_079', divisionId: 'vfl-americas', name: 'Seattle Sound V', shortName: 'SSV', country: 'Americas Virtual', stadium: 'Puget Bowl', primaryColor: '#65A30D', secondaryColor: '#1E3A8A', rating: 1764, avgGoalsScored: 1.81, avgGoalsConceded: 1.14, recentForm: 'WWDLD' },
  { id: 'vt_080', divisionId: 'vfl-americas', name: 'Boston Harbor V', shortName: 'BHV', country: 'Americas Virtual', stadium: 'Beacon Park', primaryColor: '#1E3A8A', secondaryColor: '#DC2626', rating: 1740, avgGoalsScored: 1.68, avgGoalsConceded: 1.18, recentForm: 'WDLWD' },

  // Division 5: Asia-Pacific Virtual Pro (20 unique clubs -> 10 games)
  { id: 'vt_081', divisionId: 'vfl-asia', name: 'Tokyo Shogun', shortName: 'TKS', country: 'Asia Virtual', stadium: 'Shibuya Dome', primaryColor: '#1E40AF', secondaryColor: '#DC2626', rating: 1805, avgGoalsScored: 1.97, avgGoalsConceded: 1.02, recentForm: 'WWWDW' },
  { id: 'vt_082', divisionId: 'vfl-asia', name: 'Seoul Phoenix', shortName: 'SLP', country: 'Asia Virtual', stadium: 'Han River Arena', primaryColor: '#DC2626', secondaryColor: '#111827', rating: 1790, avgGoalsScored: 1.91, avgGoalsConceded: 1.07, recentForm: 'WWDWL' },
  { id: 'vt_083', divisionId: 'vfl-asia', name: 'Osaka Sakura', shortName: 'OSS', country: 'Asia Virtual', stadium: 'Kansai Park', primaryColor: '#EC4899', secondaryColor: '#1E293B', rating: 1765, avgGoalsScored: 1.82, avgGoalsConceded: 1.13, recentForm: 'WDWWL' },
  { id: 'vt_084', divisionId: 'vfl-asia', name: 'Sydney Reef', shortName: 'SYR', country: 'Asia Virtual', stadium: 'Harbor Bridge Field', primaryColor: '#38BDF8', secondaryColor: '#0F172A', rating: 1775, avgGoalsScored: 1.86, avgGoalsConceded: 1.11, recentForm: 'WWLDW' },
  { id: 'vt_085', divisionId: 'vfl-asia', name: 'Melbourne Crown', shortName: 'MLC', country: 'Asia Virtual', stadium: 'Yarra Stadium', primaryColor: '#1E3A8A', secondaryColor: '#F8FAFC', rating: 1760, avgGoalsScored: 1.79, avgGoalsConceded: 1.15, recentForm: 'WLDWW' },
  { id: 'vt_086', divisionId: 'vfl-asia', name: 'Auckland Kiwi FC', shortName: 'AKW', country: 'Asia Virtual', stadium: 'Eden Harbor Grounds', primaryColor: '#18181B', secondaryColor: '#F8FAFC', rating: 1712, avgGoalsScored: 1.63, avgGoalsConceded: 1.24, recentForm: 'DWWLD' },
  { id: 'vt_087', divisionId: 'vfl-asia', name: 'Bangkok Lotus', shortName: 'BKL', country: 'Asia Virtual', stadium: 'Chao Phraya Arena', primaryColor: '#7C3AED', secondaryColor: '#FACC15', rating: 1698, avgGoalsScored: 1.66, avgGoalsConceded: 1.29, recentForm: 'LWWDL' },
  { id: 'vt_088', divisionId: 'vfl-asia', name: 'Singapore Merlions', shortName: 'SGM', country: 'Asia Virtual', stadium: 'Marina Bay Pitch', primaryColor: '#E11D48', secondaryColor: '#FFFFFF', rating: 1705, avgGoalsScored: 1.61, avgGoalsConceded: 1.22, recentForm: 'DDWLW' },
  { id: 'vt_089', divisionId: 'vfl-asia', name: 'Manila Pearl', shortName: 'MNP', country: 'Asia Virtual', stadium: 'Archipelago Stadium', primaryColor: '#2563EB', secondaryColor: '#FACC15', rating: 1662, avgGoalsScored: 1.49, avgGoalsConceded: 1.35, recentForm: 'LDLWW' },
  { id: 'vt_090', divisionId: 'vfl-asia', name: 'Jakarta Garuda', shortName: 'JKG', country: 'Asia Virtual', stadium: 'Nusantara Bowl', primaryColor: '#DC2626', secondaryColor: '#FFFFFF', rating: 1692, avgGoalsScored: 1.64, avgGoalsConceded: 1.28, recentForm: 'WLWDL' },
  { id: 'vt_091', divisionId: 'vfl-asia', name: 'Mumbai Monsoon', shortName: 'MBM', country: 'Asia Virtual', stadium: 'Arabian Sea Park', primaryColor: '#0284C7', secondaryColor: '#F97316', rating: 1685, avgGoalsScored: 1.59, avgGoalsConceded: 1.27, recentForm: 'WDLLW' },
  { id: 'vt_092', divisionId: 'vfl-asia', name: 'Bengal Tigers V', shortName: 'BTV', country: 'Asia Virtual', stadium: 'Salt Lake V', primaryColor: '#EA580C', secondaryColor: '#111827', rating: 1678, avgGoalsScored: 1.57, avgGoalsConceded: 1.30, recentForm: 'DLWDW' },
  { id: 'vt_093', divisionId: 'vfl-asia', name: 'Dubai Dunes', shortName: 'DBD', country: 'Asia Virtual', stadium: 'Creek Gold Arena', primaryColor: '#CA8A04', secondaryColor: '#09090B', rating: 1782, avgGoalsScored: 1.94, avgGoalsConceded: 1.09, recentForm: 'WWDWD' },
  { id: 'vt_094', divisionId: 'vfl-asia', name: 'Riyadh Falcons V', shortName: 'RFV', country: 'Asia Virtual', stadium: 'King Oasis Dome', primaryColor: '#15803D', secondaryColor: '#FFFFFF', rating: 1812, avgGoalsScored: 2.08, avgGoalsConceded: 0.99, recentForm: 'WWWWW' },
  { id: 'vt_095', divisionId: 'vfl-asia', name: 'Doha Mirage', shortName: 'DHM', country: 'Asia Virtual', stadium: 'Pearl Gulf Stadium', primaryColor: '#881337', secondaryColor: '#F8FAFC', rating: 1770, avgGoalsScored: 1.85, avgGoalsConceded: 1.12, recentForm: 'WWLDW' },
  { id: 'vt_096', divisionId: 'vfl-asia', name: 'Muscat Pearl', shortName: 'MSP', country: 'Asia Virtual', stadium: 'Oman Bay Park', primaryColor: '#B91C1C', secondaryColor: '#16A34A', rating: 1690, avgGoalsScored: 1.56, avgGoalsConceded: 1.24, recentForm: 'DWLDD' },
  { id: 'vt_097', divisionId: 'vfl-asia', name: 'Amman Citadel', shortName: 'AMC', country: 'Asia Virtual', stadium: 'Levant Grounds', primaryColor: '#0F766E', secondaryColor: '#FFFFFF', rating: 1702, avgGoalsScored: 1.62, avgGoalsConceded: 1.21, recentForm: 'WLDWL' },
  { id: 'vt_098', divisionId: 'vfl-asia', name: 'Hanoi Dragons', shortName: 'HND', country: 'Asia Virtual', stadium: 'Red River Field', primaryColor: '#DC2626', secondaryColor: '#FACC15', rating: 1718, avgGoalsScored: 1.69, avgGoalsConceded: 1.19, recentForm: 'WDWLD' },
  { id: 'vt_099', divisionId: 'vfl-asia', name: 'Taipei Sky', shortName: 'TPS', country: 'Asia Virtual', stadium: 'Formosa Park', primaryColor: '#0EA5E9', secondaryColor: '#FFFFFF', rating: 1670, avgGoalsScored: 1.51, avgGoalsConceded: 1.32, recentForm: 'LLDWW' },
  { id: 'vt_100', divisionId: 'vfl-asia', name: 'Perth Outback', shortName: 'POB', country: 'Asia Virtual', stadium: 'Swan River Arena', primaryColor: '#7C3AED', secondaryColor: '#F97316', rating: 1736, avgGoalsScored: 1.75, avgGoalsConceded: 1.20, recentForm: 'WLWWD' },
];

export const VIRTUAL_TEAMS: TeamRecord[] = VIRTUAL_CLUB_SEEDS.map((club) => ({
  id: club.id,
  provider: 'CATALOG',
  name: club.name,
  shortName: club.shortName,
  country: club.country,
  venueName: club.stadium,
  primaryColor: club.primaryColor,
  secondaryColor: club.secondaryColor,
  rating: club.rating,
  avgGoalsScored: club.avgGoalsScored,
  avgGoalsConceded: club.avgGoalsConceded,
  recentForm: club.recentForm,
}));

const VIRTUAL_PLAYERS = [
  'K. Mensah', 'E. Boateng', 'I. Appiah', 'S. Owusu', 'M. Tetteh',
  'L. Silva', 'M. Rossi', 'D. Kovac', 'J. Lindqvist', 'R. Alvarez',
  'A. Diallo', 'Y. Benali', 'C. Okafor', 'T. Kamara', 'N. Ndlovu',
  'H. Tanaka', 'J. Park', 'K. Al-Harbi', 'L. Nguyen', 'B. Vance',
  'G. Morales', 'F. Pereira', 'O. Demir', 'P. Novak', 'E. Larsen',
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashNumbers(a: number, b: number, c = 0): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function samplePoisson(lambda: number, rand: () => number, maxGoals = 5): number {
  const safeLambda = Math.max(0.25, Math.min(lambda, 3.6));
  const L = Math.exp(-safeLambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rand();
  } while (p > L && k <= maxGoals + 1);
  return Math.min(maxGoals, k - 1);
}

export function getVirtualRoundMeta(nowMs = Date.now()): VirtualRoundMeta {
  const cycleIndex = Math.floor(nowMs / VIRTUAL_ROUND_DURATION_MS);
  const roundStartMs = cycleIndex * VIRTUAL_ROUND_DURATION_MS;
  const roundEndMs = roundStartMs + VIRTUAL_ROUND_DURATION_MS;
  const elapsedMs = Math.max(0, nowMs - roundStartMs);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const remainingSeconds = Math.max(0, Math.ceil((roundEndMs - nowMs) / 1000));
  const elapsedMinutes = Math.floor(elapsedMs / 60_000);

  let phase: VirtualRoundMeta['phase'] = 'FIRST_HALF';
  let currentMinute = 1;
  if (elapsedMinutes < 45) {
    phase = 'FIRST_HALF';
    currentMinute = Math.max(1, elapsedMinutes + 1);
  } else if (elapsedMinutes === 45 && elapsedMs % 60_000 < 30_000) {
    phase = 'HALF_TIME';
    currentMinute = 45;
  } else {
    phase = 'SECOND_HALF';
    currentMinute = Math.min(90, Math.max(46, elapsedMinutes + 1));
  }

  const roundNumber = Math.max(1, cycleIndex - ROUND_EPOCH_OFFSET);
  return {
    cycleIndex,
    roundNumber,
    startedAt: new Date(roundStartMs).toISOString(),
    endsAt: new Date(roundEndMs).toISOString(),
    elapsedSeconds,
    remainingSeconds,
    currentMinute,
    phase,
    totalGames: VIRTUAL_GAMES_PER_ROUND,
    nextRoundNumber: roundNumber + 1,
  };
}

function buildCycleFixtures(cycleIndex: number, nowMs: number): FixtureRecord[] {
  const roundStartMs = cycleIndex * VIRTUAL_ROUND_DURATION_MS;
  const roundEndMs = roundStartMs + VIRTUAL_ROUND_DURATION_MS;
  const roundNumber = Math.max(1, cycleIndex - ROUND_EPOCH_OFFSET);
  const isFinished = nowMs >= roundEndMs;
  const isUpcoming = nowMs < roundStartMs;
  const elapsedMs = Math.max(0, nowMs - roundStartMs);
  const elapsedMinutes = Math.floor(elapsedMs / 60_000);

  let status: FixtureRecord['status'] = 'LIVE';
  let currentMinute = 1;
  if (isFinished) {
    status = 'FT';
    currentMinute = 90;
  } else if (isUpcoming) {
    status = 'UPCOMING';
    currentMinute = 0;
  } else if (elapsedMinutes < 45) {
    status = 'LIVE';
    currentMinute = Math.max(1, elapsedMinutes + 1);
  } else if (elapsedMinutes === 45 && elapsedMs % 60_000 < 30_000) {
    status = 'HT';
    currentMinute = 45;
  } else {
    status = 'LIVE';
    currentMinute = Math.min(90, Math.max(46, elapsedMinutes + 1));
  }

  const kickoffIso = new Date(roundStartMs).toISOString();
  const updatedIso = new Date(nowMs).toISOString();
  const fixtures: FixtureRecord[] = [];
  let gameSlot = 0;

  for (let divIdx = 0; divIdx < VIRTUAL_LEAGUES.length; divIdx += 1) {
    const league = VIRTUAL_LEAGUES[divIdx];
    const divClubs = VIRTUAL_CLUB_SEEDS.filter((c) => c.divisionId === league.id);
    const rng = mulberry32(hashNumbers(cycleIndex, divIdx + 17, 901));

    // Deterministic Fisher-Yates shuffle per division so every round pairs all 20 unique clubs into 10 unique fixtures
    const shuffled = [...divClubs];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }

    for (let pairIdx = 0; pairIdx < 10; pairIdx += 1) {
      gameSlot += 1;
      const home = shuffled[pairIdx * 2];
      const away = shuffled[pairIdx * 2 + 1];
      const matchRng = mulberry32(hashNumbers(cycleIndex, gameSlot, 4099));

      // Compute realistic expected goals for deterministic match outcome script
      const eloDiff = (home.rating - away.rating) / 400;
      const homeLambda = Math.max(
        0.45,
        Math.min(3.3, (home.avgGoalsScored + away.avgGoalsConceded) / 2 + 0.22 + eloDiff * 0.35)
      );
      const awayLambda = Math.max(
        0.35,
        Math.min(2.9, (away.avgGoalsScored + home.avgGoalsConceded) / 2 - eloDiff * 0.3)
      );

      const finalHomeGoals = samplePoisson(homeLambda, matchRng, 5);
      const finalAwayGoals = samplePoisson(awayLambda, matchRng, 5);

      const allEvents: FixtureRecord['events'] = [];
      const usedMinutes = new Set<number>();
      const pickMinute = (minM = 2, maxM = 89) => {
        for (let tries = 0; tries < 20; tries += 1) {
          const m = minM + Math.floor(matchRng() * (maxM - minM + 1));
          if (!usedMinutes.has(m)) {
            usedMinutes.add(m);
            return m;
          }
        }
        return Math.min(maxM, minM + Math.floor(matchRng() * (maxM - minM + 1)));
      };

      for (let g = 0; g < finalHomeGoals; g += 1) {
        const minute = pickMinute(2, 89);
        const scorer = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        const assist = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        allEvents.push({
          minute,
          team: 'HOME',
          type: 'GOAL',
          detail: 'Normal Goal',
          player: scorer,
          assist: assist !== scorer ? assist : null,
          label: `Goal · ${home.shortName} (${scorer})`,
        });
      }

      for (let g = 0; g < finalAwayGoals; g += 1) {
        const minute = pickMinute(2, 89);
        const scorer = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        const assist = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        allEvents.push({
          minute,
          team: 'AWAY',
          type: 'GOAL',
          detail: 'Normal Goal',
          player: scorer,
          assist: assist !== scorer ? assist : null,
          label: `Goal · ${away.shortName} (${scorer})`,
        });
      }

      const cardCount = 1 + Math.floor(matchRng() * 4);
      for (let c = 0; c < cardCount; c += 1) {
        const minute = pickMinute(8, 88);
        const teamSide: 'HOME' | 'AWAY' = matchRng() < 0.5 ? 'HOME' : 'AWAY';
        const player = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        allEvents.push({
          minute,
          team: teamSide,
          type: 'YELLOW',
          detail: 'Yellow Card',
          player,
          label: `Yellow Card · ${teamSide === 'HOME' ? home.shortName : away.shortName} (${player})`,
        });
      }

      allEvents.sort((a, b) => a.minute - b.minute);

      const visibleEvents =
        status === 'FT'
          ? allEvents
          : status === 'UPCOMING'
            ? []
            : allEvents.filter((ev) => ev.minute <= currentMinute);

      const liveHomeScore = visibleEvents.filter(
        (ev) => ev.type === 'GOAL' && ev.team === 'HOME'
      ).length;
      const liveAwayScore = visibleEvents.filter(
        (ev) => ev.type === 'GOAL' && ev.team === 'AWAY'
      ).length;

      const progress = status === 'FT' ? 1 : status === 'UPCOMING' ? 0 : currentMinute / 90;
      const basePoss = Math.round(
        Math.max(34, Math.min(66, 50 + eloDiff * 14 + (matchRng() - 0.5) * 10))
      );
      const homeShots = Math.max(liveHomeScore, Math.round((8 + homeLambda * 4) * progress));
      const awayShots = Math.max(liveAwayScore, Math.round((7 + awayLambda * 4) * progress));
      const homeOnTarget = Math.max(liveHomeScore, Math.round(homeShots * 0.42));
      const awayOnTarget = Math.max(liveAwayScore, Math.round(awayShots * 0.42));
      const homeCorners = Math.round((4 + homeLambda * 2) * progress);
      const awayCorners = Math.round((3 + awayLambda * 2) * progress);
      const h2hEdge = Number(((matchRng() - 0.45) * 0.24).toFixed(3));

      const slotStr = String(gameSlot).padStart(2, '0');
      fixtures.push({
        id: `vf-c${cycleIndex}-g${slotStr}`,
        provider: 'CATALOG',
        leagueId: league.id,
        homeTeamId: home.id,
        awayTeamId: away.id,
        category: 'VIRTUAL',
        kickoffAt: kickoffIso,
        status,
        statusShort: status === 'LIVE' ? `${currentMinute}'` : status,
        statusLong:
          status === 'FT'
            ? 'Virtual Full Time'
            : status === 'HT'
              ? 'Virtual Half Time'
              : status === 'LIVE'
                ? `Virtual Round #${roundNumber} · Live`
                : `Virtual Round #${roundNumber}`,
        minute: currentMinute,
        homeScore: liveHomeScore,
        awayScore: liveAwayScore,
        popular: pairIdx < 2,
        h2hHomeEdge: h2hEdge,
        venue: home.stadium,
        round: `Virtual Round #${roundNumber}`,
        statistics:
          status === 'UPCOMING'
            ? []
            : [
                { label: 'Ball Possession', home: `${basePoss}%`, away: `${100 - basePoss}%` },
                { label: 'Total Shots', home: homeShots, away: awayShots },
                { label: 'Shots on Target', home: homeOnTarget, away: awayOnTarget },
                { label: 'Corner Kicks', home: homeCorners, away: awayCorners },
                {
                  label: 'Yellow Cards',
                  home: visibleEvents.filter((e) => e.type === 'YELLOW' && e.team === 'HOME').length,
                  away: visibleEvents.filter((e) => e.type === 'YELLOW' && e.team === 'AWAY').length,
                },
              ],
        events: visibleEvents,
        updatedAt: updatedIso,
      });
    }
  }

  return fixtures;
}

/**
 * Reconstructs any historical or current virtual fixture deterministically by ID (`vf-c{cycleIndex}-g{01..50}`).
 * Guarantees bets placed on earlier 90-minute rounds always settle accurately even after server restarts.
 */
export function resolveVirtualFixtureById(
  fixtureId: string,
  nowMs = Date.now()
): FixtureRecord | null {
  const match = /^vf-c(\d+)-g(\d{2})$/.exec(fixtureId);
  if (!match) return null;
  const cycleIndex = Number(match[1]);
  if (!Number.isFinite(cycleIndex) || cycleIndex <= 0) return null;
  const cycleFixtures = buildCycleFixtures(cycleIndex, nowMs);
  return cycleFixtures.find((f) => f.id === fixtureId) ?? null;
}

/**
 * Synchronizes the 5 Virtual Divisions, 100 unique virtual teams, the 50 active
 * 90-minute virtual games, and the 50 just-finished previous round games into `store`.
 * Returns the newly completed FT fixtures so the caller can immediately auto-settle bets.
 */
export function syncVirtualFixturesIntoStore(
  store: AppStoreData,
  nowMs = Date.now()
): {
  round: VirtualRoundMeta;
  activeFixtures: FixtureRecord[];
  previousFixtures: FixtureRecord[];
  finishedFixturesToSettle: FixtureRecord[];
} {
  const round = getVirtualRoundMeta(nowMs);
  const activeFixtures = buildCycleFixtures(round.cycleIndex, nowMs);
  const previousFixtures = buildCycleFixtures(round.cycleIndex - 1, nowMs);

  // Ensure all 5 virtual leagues exist (replace legacy single 'vfl' league if unused)
  const virtualLeagueIds = new Set(VIRTUAL_LEAGUES.map((l) => l.id));
  store.leagues = [
    ...store.leagues.filter((l) => !virtualLeagueIds.has(l.id) && l.id !== 'vfl'),
    ...VIRTUAL_LEAGUES,
  ];

  // Ensure all 100 unique virtual teams exist
  const virtualTeamIds = new Set(VIRTUAL_TEAMS.map((t) => t.id));
  store.teams = [
    ...store.teams.filter((t) => !virtualTeamIds.has(t.id)),
    ...VIRTUAL_TEAMS,
  ];

  // Keep any non-VIRTUAL fixtures untouched, plus any ADMIN_PUBLISHED virtual fixtures.
  // Replace auto-generated CATALOG virtual fixtures with current 50 active + previous 50 FT.
  const nonAutoVirtual = store.fixtures.filter(
    (f) => f.category !== 'VIRTUAL' || f.provider === 'ADMIN_PUBLISHED'
  );
  store.fixtures = [...nonAutoVirtual, ...activeFixtures, ...previousFixtures];

  return {
    round,
    activeFixtures,
    previousFixtures,
    finishedFixturesToSettle: previousFixtures,
  };
}
