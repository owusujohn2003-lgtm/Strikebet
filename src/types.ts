export type UserRole = 'USER' | 'SUB_ADMIN' | 'ADMIN';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'SELF_EXCLUDED';
export type KycStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
export type FixtureCategory = 'FOOTBALL' | 'VIRTUAL' | 'EGAMES';
export type MarketKey =
  | '1X2'
  | 'DOUBLE_CHANCE'
  | 'DRAW_NO_BET'
  | 'OU_0_5'
  | 'OU_1_5'
  | 'OU_2_5'
  | 'OU_3_5'
  | 'OU_4_5'
  | 'BTTS'
  | 'BTTS_AND_WIN'
  | 'DOUBLE_CHANCE_AND_BTTS'
  | 'ODD_EVEN'
  | 'EXACT_GOALS'
  | 'WIN_TO_NIL'
  | 'CLEAN_SHEET_HOME'
  | 'CLEAN_SHEET_AWAY'
  | 'FIRST_HALF_1X2'
  | 'FIRST_HALF_OU_0_5'
  | 'FIRST_HALF_OU_1_5'
  | 'FIRST_HALF_CORRECT_SCORE'
  | 'SECOND_HALF_1X2'
  | 'SECOND_HALF_OU_0_5'
  | 'SECOND_HALF_OU_1_5'
  | 'HIGHEST_SCORING_HALF'
  | 'HT_FT'
  | 'HOME_TEAM_OU_1_5'
  | 'AWAY_TEAM_OU_1_5'
  | 'CORRECT_SCORE'
  | 'ASIAN_HANDICAP';

export interface UserProfile {
  id: string;
  accountId: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  fullName: string;
  phone: string;
  dateOfBirth: string | null;
  ageVerified: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  kycStatus: KycStatus;
  kycIdType?: string | null;
  kycIdNumberMasked?: string | null;
  dailyDepositLimitGhs: number;
  dailyLossLimitGhs: number;
  selfExcludedUntil: string | null;
  referredBySubAdminId: string | null;
  referralCodeUsed: string | null;
  permissions?: string[];
  createdAt: string;
}

export interface Wallet {
  userId: string;
  currency: 'GHS';
  availableBalance: number;
  pendingBalance: number;
  totalDeposits: number;
  totalWithdrawals: number;
  totalStakes: number;
  totalWinnings: number;
  updatedAt: string;
}

export interface LedgerTransaction {
  id: string;
  reference: string;
  userId?: string;
  userEmail?: string | null;
  type: string;
  status?: 'COMPLETED' | 'PENDING' | 'FAILED' | 'REVERSED';
  direction?: 'CREDIT' | 'DEBIT';
  relatedBetId?: string | null;
  adminId?: string | null;
  adminEmail?: string | null;
  userRole?: UserRole;
  debitAccount: string;
  creditAccount: string;
  amountGhs: number;
  balanceBeforeGhs: number;
  balanceAfterGhs: number;
  description: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type AdminWalletControlAction =
  | 'CLEAR'
  | 'ADD'
  | 'DEDUCT'
  | 'SET'
  | 'PROMOTIONAL_CREDIT'
  | 'REVERSAL';

export interface WalletControlAccount {
  id: string;
  accountId: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountStatus;
  phone: string;
  currentBalanceGhs: number;
  availableBalanceGhs: number;
  pendingBalanceGhs: number;
  totalDepositsGhs: number;
  totalStakesGhs: number;
  totalWinningsGhs: number;
  totalWithdrawalsGhs: number;
  updatedAt: string;
  createdAt: string;
}

export interface WalletControlAdjustmentRow {
  id: string;
  reference: string;
  userId: string;
  userEmail: string;
  targetName: string;
  targetRole: string;
  type: string;
  action: string;
  direction: 'CREDIT' | 'DEBIT';
  status: string;
  amountGhs: number;
  balanceBeforeGhs: number;
  balanceAfterGhs: number;
  reason: string;
  adminId: string | null;
  adminEmail: string;
  relatedBetId: string | null;
  description: string;
  createdAt: string;
}

export interface FinancialSecurityAlert {
  id: string;
  alertType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  userId: string | null;
  userEmail: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  relatedEntityId: string | null;
  title: string;
  details: string;
  metadata: Record<string, unknown>;
  status: 'OPEN' | 'RESOLVED';
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface FinancialReconciliationSummary {
  totalUserWalletLiabilitiesGhs: number;
  totalSubAdminWalletLiabilitiesGhs: number;
  totalAdminWalletBalancesGhs: number;
  totalPendingEscrowGhs: number;
  totalDepositsGhs: number;
  totalWithdrawalsGhs: number;
  totalStakesGhs: number;
  totalWinningPayoutsGhs: number;
  totalCashoutPayoutsGhs: number;
  totalVoidRefundsGhs: number;
  totalAdminAdjustmentsCreditGhs: number;
  totalAdminAdjustmentsDebitGhs: number;
  totalAdminAdjustmentsNetGhs: number;
  totalPromotionalCreditsGhs: number;
  totalReversalsGhs: number;
  pendingTransactionsCount: number;
  pendingTransactionsGhs: number;
  failedTransactionsCount: number;
  failedTransactionsGhs: number;
  unreconciledTransactionsCount: number;
  unreconciledTransactionsGhs: number;
  openSecurityAlertsCount: number;
}

export interface League {
  id: string;
  name: string;
  country: string;
  category: FixtureCategory;
  badgeCode: string;
  logoUrl?: string | null;
  accentColor: string;
  priority: number;
}

export interface Team {
  id: string;
  name: string;
  shortName: string;
  country: string;
  logoUrl?: string | null;
  primaryColor: string;
  secondaryColor: string;
  rating: number;
  avgGoalsScored: number;
  avgGoalsConceded: number;
  recentForm: string;
}

export interface OddSelection {
  selectionKey: string;
  selectionLabel: string;
  odds: number;
  probability: number;
  fairOdds: number;
  source: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
}

export interface MarketOdds {
  marketKey: MarketKey;
  marketLabel: string;
  marginPercent: number;
  source: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
  selections: OddSelection[];
}

export interface Fixture {
  id: string;
  internalFixtureId?: string;
  highlightlyFixtureId?: string | null;
  apiFootballFixtureId?: string | null;
  verifiedByProvider?: string | null;
  providerUpdatedAt?: string | null;
  homeTeamBadge?: string | null;
  awayTeamBadge?: string | null;
  competitionLogo?: string | null;
  provider: string;
  leagueId: string;
  homeTeamId: string;
  awayTeamId: string;
  category: FixtureCategory;
  kickoffAt: string;
  status: 'UPCOMING' | 'LIVE' | 'HT' | 'FT' | 'POSTPONED' | 'CANCELLED';
  statusShort?: string | null;
  statusLong?: string | null;
  minute: number;
  homeScore: number;
  awayScore: number;
  popular: boolean;
  venue: string;
  venueCity?: string | null;
  referee?: string | null;
  season?: number | null;
  round?: string | null;
  statistics?: Array<{ label: string; home: string | number; away: string | number }>;
  events: Array<{
    minute: number;
    extraMinute?: number | null;
    team: 'HOME' | 'AWAY';
    type: string;
    detail?: string | null;
    player?: string | null;
    assist?: string | null;
    label: string;
  }>;
  externalBookmakerOdds?: {
    home: number;
    draw: number;
    away: number;
    providerName: string;
    capturedAt: string;
  };
  league: League;
  homeTeam: Team;
  awayTeam: Team;
  expectedGoals: {
    lambdaHome: number;
    lambdaAway: number;
    homeWinProb: number;
    drawProb: number;
    awayWinProb: number;
  };
  markets: MarketOdds[];
  oddsSource: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
}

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

export type SystemBetType =
  | 'TRIXIE'
  | 'PATENT'
  | 'YANKEE'
  | 'LUCKY_15'
  | 'HEINZ'
  | 'SUPER_HEINZ'
  | 'GOLIATH';

export interface SlipSelection {
  fixtureId: string;
  matchLabel: string;
  homeTeam?: string;
  awayTeam?: string;
  homeTeamLogo?: string | null;
  awayTeamLogo?: string | null;
  homePrimaryColor?: string;
  homeSecondaryColor?: string;
  awayPrimaryColor?: string;
  awaySecondaryColor?: string;
  leagueName: string;
  kickoffAt?: string;
  matchStatus?: Fixture['status'];
  marketKey: MarketKey;
  marketLabel: string;
  selectionKey: string;
  selectionLabel: string;
  odds: number;
  originalOdds?: number;
  source: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
}

export interface OddsChangeItem {
  fixtureId: string;
  matchLabel: string;
  marketKey: MarketKey;
  selectionKey: string;
  selectionLabel: string;
  previousOdds: number;
  currentOdds: number;
}

export interface SlipValidationResponse {
  valid: boolean;
  error?: string;
  oddsChanged: boolean;
  changes: OddsChangeItem[];
  combinedOdds: number;
  selections: Array<{
    fixtureId: string;
    matchLabel: string;
    homeTeam: string;
    awayTeam: string;
    homeTeamLogo?: string | null;
    awayTeamLogo?: string | null;
    homePrimaryColor?: string;
    homeSecondaryColor?: string;
    awayPrimaryColor?: string;
    awaySecondaryColor?: string;
    leagueName: string;
    kickoffAt: string;
    matchStatus: Fixture['status'];
    marketKey: MarketKey;
    marketLabel: string;
    selectionKey: string;
    selectionLabel: string;
    odds: number;
    source: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
    available: boolean;
    reason?: string;
  }>;
}

export interface CashoutOfferQuote {
  offerId: string;
  betId: string;
  available: boolean;
  maxQuoteGhs: number;
  offeredAmountGhs: number;
  pricingMarginPercent: number;
  expiresAt: string;
  expiresInSeconds: number;
  reason?: string | null;
}

export interface BetRecord {
  id: string;
  reference: string;
  bookingCode?: string | null;
  userId: string;
  userEmail?: string;
  userAccountId?: string;
  userName?: string;
  betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
  systemType?: SystemBetType | null;
  unitStakeGhs?: number | null;
  combinationCount?: number | null;
  mode: 'SANDBOX' | 'LIVE';
  stakeGhs: number;
  combinedOdds: number;
  originalCombinedOdds?: number | null;
  potentialWinGhs: number;
  originalPotentialWinGhs?: number | null;
  actualPayoutGhs?: number;
  profitGhs?: number;
  status: 'PENDING' | 'WON' | 'LOST' | 'CANCELLED' | 'VOID' | 'CASHED_OUT';
  voidReason?: string | null;
  settlementError?: string | null;
  cashedOutAmountGhs?: number | null;
  isPartialCashout?: boolean;
  cashoutQuoteGhs?: number;
  cashoutAvailable?: boolean;
  cashoutUnavailableReason?: string | null;
  openBucket?: 'LIVE' | 'UPCOMING' | 'PENDING_SETTLEMENT';
  selections: Array<{
    fixtureId: string;
    matchLabel: string;
    homeTeam?: string;
    awayTeam?: string;
    homeTeamLogo?: string | null;
    awayTeamLogo?: string | null;
    homePrimaryColor?: string;
    homeSecondaryColor?: string;
    awayPrimaryColor?: string;
    awaySecondaryColor?: string;
    leagueName: string;
    kickoffAt?: string;
    marketKey: string;
    marketLabel: string;
    selectionKey: string;
    selectionLabel: string;
    oddsTaken: number;
    currentOdds?: number;
    oddsSource: string;
    status: string;
    displayStatus?: 'PENDING' | 'RUNNING' | 'WON' | 'LOST' | 'VOID';
    voidReason?: string | null;
    finalScore?: string | null;
    settledAt?: string | null;
    matchStatus?: Fixture['status'];
    liveMinute?: number;
    homeScore?: number;
    awayScore?: number;
    fixtureUpdatedAt?: string;
  }>;
  settledAt: string | null;
  winCelebratedAt?: string | null;
  createdAt: string;
}

export interface BetDetailsResponse {
  bet: BetRecord;
  customer: {
    id: string;
    fullName: string;
    email: string;
    accountId: string;
  };
  financials: {
    stakeGhs: number;
    totalOdds: number;
    originalCombinedOdds: number | null;
    potentialWinGhs: number;
    actualPayoutGhs: number;
    profitGhs: number;
    cashoutAmountGhs: number | null;
    walletTransactionReference: string | null;
    payoutTransactionReference: string | null;
    walletTransactions: Array<{
      id: string;
      type: string;
      amountGhs: number;
      balanceAfterGhs: number;
      description: string;
      createdAt: string;
    }>;
  };
  cashoutTransactions: Array<{
    id: string;
    offerId: string;
    amountGhs: number;
    isPartial: boolean;
    walletTxId: string | null;
    status: string;
    createdAt: string;
  }>;
  statusHistory: Array<{
    id: string;
    previousStatus: string | null;
    newStatus: string;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface ScheduledGoalEvent {
  id: string;
  minute: number;
  team: 'HOME' | 'AWAY';
  goals: number;
  scorer?: string | null;
}

export interface PublishedGoalSchedule {
  enabled: boolean;
  plannedHomeGoals: number;
  plannedAwayGoals: number;
  autoFinishAt90: boolean;
  manualOverride?: boolean;
  events: ScheduledGoalEvent[];
}

export interface AdminPublishedGame {
  id: string;
  leagueName: string;
  leagueCountry: string;
  homeTeamName: string;
  awayTeamName: string;
  kickoffAt: string;
  status: Fixture['status'];
  minute: number;
  homeScore: number;
  awayScore: number;
  popular: boolean;
  venue: string;
  publishedByUserId: string | null;
  publishedByEmail: string | null;
  publishedByRole: UserRole | null;
  canManage: boolean;
  pendingBetsCount: number;
  customOdds?: {
    home?: number;
    draw?: number;
    away?: number;
    over25?: number;
    under25?: number;
    bttsYes?: number;
    bttsNo?: number;
  } | null;
  goalSchedule?: PublishedGoalSchedule | null;
  updatedAt: string;
}

export interface BookingCodeRecord {
  id: string;
  code: string;
  betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
  stakeGhs: number;
  combinedOdds: number;
  potentialReturnGhs: number;
  status: 'BOOKED' | 'ACCEPTED' | 'EXPIRED';
  linkedBetId: string | null;
  linkedBetReference?: string | null;
  expiresAt: string | null;
  createdAt: string;
  folds?: number;
  availableCount?: number;
  totalCount?: number;
  recommendedTitle?: string;
  selections: Array<{
    fixtureId: string;
    matchLabel: string;
    homeTeam?: string;
    awayTeam?: string;
    leagueName: string;
    leagueLogoUrl?: string | null;
    leagueBadgeCode?: string | null;
    leagueAccentColor?: string | null;
    kickoffAt?: string;
    marketKey: MarketKey;
    marketLabel: string;
    selectionKey: string;
    selectionLabel: string;
    oddsTaken: number;
    currentOdds?: number;
    oddsChanged?: boolean;
    oddsSource: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
    matchStatus?: Fixture['status'];
    liveMinute?: number;
    homeScore?: number;
    awayScore?: number;
    available?: boolean;
    unavailableReason?: string | null;
    status: string;
  }>;
}

export interface BetHistoryRecord {
  id: string;
  betId: string;
  reference: string;
  bookingCode: string | null;
  betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
  mode: 'SANDBOX' | 'LIVE';
  outcome: 'WON' | 'LOST' | 'CANCELLED' | 'VOID' | 'CASHED_OUT';
  stakeGhs: number;
  combinedOdds: number;
  finalReturnGhs: number;
  profitGhs?: number;
  voidReason?: string | null;
  isPartialCashout?: boolean;
  selections: BetRecord['selections'];
  settledAt: string;
}

export interface PayoutContactConfig {
  whatsappUrl: string;
  contactName: string;
  note: string;
  updatedAt: string | null;
}

export interface PaymentProvider {
  code: string;
  name: string;
  category: 'AGGREGATOR' | 'MOBILE_MONEY';
  enabled: boolean;
  mode: 'SANDBOX' | 'LIVE';
  configured: boolean;
  supportsDirectInit: boolean;
  supportsWebhook: boolean;
  minDepositGhs: number;
  maxDepositGhs: number;
  minWithdrawGhs: number;
  maxWithdrawGhs: number;
  docsUrl: string;
  envKeys: string[];
  notes: string;
}

export interface PaymentApprovalStatus {
  ghanaLicenseVerified: boolean;
  markupPayApproved: boolean;
  mtnMomoApproved: boolean;
  realMoneyBettingEnabled: boolean;
  markupPayCredentialsConfigured: boolean;
  markupPayKeyType: 'LIVE' | 'SANDBOX' | 'MISSING';
  markupPayGatewayMode: 'SANDBOX' | 'LIVE';
  webhookSecretConfigured: boolean;
  webhookUrl: string;
  liveMtnMomoDepositsAllowed: boolean;
  sandboxModeActive: boolean;
  sandboxTestingDisabled?: boolean;
  sandboxTestingAvailable?: boolean;
  webhookOnlyConfirmationEnforced: boolean;
  screenshotCreditingAllowed: boolean;
  missingRequirements: string[];
  ghanaLicenseNumber: string;
  paymentApprovalNote: string;
  paymentApprovalUpdatedAt: string | null;
  complianceNotice: string;
}

export interface DepositRecord {
  id: string;
  reference: string;
  userId: string;
  userEmail?: string;
  userAccountId?: string;
  providerCode: string;
  mode: 'SANDBOX' | 'LIVE';
  amountGhs: number;
  phone: string;
  status: 'INITIATED' | 'PENDING' | 'VERIFIED' | 'FAILED' | 'REFUNDED';
  providerReference: string | null;
  checkoutUrl: string | null;
  statusMessage: string;
  verifiedAt: string | null;
  createdAt: string;
}

export interface WithdrawalRecord {
  id: string;
  reference: string;
  userId: string;
  userEmail?: string;
  userAccountId?: string;
  providerCode: string;
  amountGhs: number;
  accountDetails: string;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'PAID';
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export type WithdrawalAccessStatus = 'ACTIVE' | 'RESTRICTED';
export type WithdrawalRestrictionType = 'TEMPORARY' | 'MANUAL_REVIEW';
export type WithdrawalRestrictionAction = 'RESTRICTED' | 'DISCLAIMER_UPDATED' | 'RESTORED';

export interface CustomerWithdrawalRestriction {
  status: WithdrawalAccessStatus;
  restrictionType: WithdrawalRestrictionType;
  reason: string;
  disclaimerMessage: string;
  restrictedAt: string | null;
  updatedAt: string;
  source?: 'INDIVIDUAL' | 'ASSIGNED_ADMIN_GROUP';
}

export interface AssignedGroupWithdrawalRestriction {
  scopeKey: string;
  adminUserId: string;
  adminEmail: string;
  adminRole: 'ADMIN' | 'SUB_ADMIN';
  active: boolean;
  restrictionType: WithdrawalRestrictionType;
  reason: string;
  disclaimerMessage: string;
  restrictedAt: string;
  updatedAt: string;
  restoredAt: string | null;
  resolutionNote?: string | null;
}

export interface WithdrawalRestrictionRecord {
  userId: string;
  userEmail: string;
  userAccountId: string;
  userFullName: string;
  status: WithdrawalAccessStatus;
  restrictionType: WithdrawalRestrictionType;
  reason: string;
  disclaimerMessage: string;
  restrictedByUserId: string | null;
  restrictedByEmail: string | null;
  restrictedByRole: UserRole | null;
  restrictedAt: string | null;
  updatedByUserId: string | null;
  updatedByEmail: string | null;
  updatedAt: string;
  restoredByUserId: string | null;
  restoredByEmail: string | null;
  restoredByRole: UserRole | null;
  restoredAt: string | null;
  resolutionNote: string | null;
  source?: 'INDIVIDUAL' | 'ASSIGNED_ADMIN_GROUP';
}

export interface WithdrawalRestrictionHistoryRecord {
  id: string;
  userId: string;
  userEmail: string;
  userAccountId: string;
  userFullName: string;
  action: WithdrawalRestrictionAction;
  previousStatus: WithdrawalAccessStatus;
  newStatus: WithdrawalAccessStatus;
  restrictionType: WithdrawalRestrictionType;
  reason: string;
  disclaimerMessage: string;
  resolutionNote: string | null;
  restrictedByUserId: string | null;
  restrictedByEmail: string | null;
  restrictedByRole: UserRole | null;
  restrictedAt: string | null;
  restoredByUserId: string | null;
  restoredByEmail: string | null;
  restoredByRole: UserRole | null;
  restoredAt: string | null;
  actorUserId: string;
  actorEmail: string;
  actorRole: UserRole;
  createdAt: string;
}

export interface WithdrawalRestrictionCustomerSummary {
  id: string;
  accountId: string;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
  accountStatus: AccountStatus;
  kycStatus: KycStatus;
  referredBySubAdminId: string | null;
  availableBalanceGhs: number;
  pendingBalanceGhs: number;
  totalWithdrawalsGhs: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsGhs: number;
  withdrawalAccessStatus: WithdrawalAccessStatus;
  restriction: WithdrawalRestrictionRecord | null;
  canModifyRestriction: boolean;
  createdAt: string;
}

export interface Promotion {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  code: string;
  category: string;
  minStakeGhs: number;
  endsAt: string;
}

export interface NotificationItem {
  id: string;
  category: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface StandingItem {
  position: number;
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd?: number;
  points: number;
  form?: string | null;
  description?: string | null;
  team: Team | null;
}

export interface FixtureDetailsPayload {
  fixtureId: string;
  externalId: string;
  provider: string;
  timezone: string;
  events: Fixture['events'];
  statistics: Array<{ label: string; home: string | number; away: string | number }>;
  lineups: Array<{
    teamId: string;
    teamName: string;
    teamLogo: string | null;
    formation: string | null;
    coachName: string | null;
    startXI: Array<{ id: number | null; name: string; number: number | null; pos: string | null }>;
    substitutes: Array<{ id: number | null; name: string; number: number | null; pos: string | null }>;
  }>;
  referee: string | null;
  venue: string | null;
  venueCity: string | null;
  statusShort: string | null;
  statusLong: string | null;
  halftimeScore: { home: number | null; away: number | null } | null;
  fulltimeScore: { home: number | null; away: number | null } | null;
  fetchedAt: string;
  fromCache: boolean;
}

export interface MaintenanceStatus {
  depositsLocked: boolean;
  withdrawalsLocked: boolean;
  depositsMaintenanceMessage: string;
  withdrawalsMaintenanceMessage: string;
  maintenanceUpdatedAt: string | null;
  maintenanceUpdatedBy: string | null;
}

export interface PublicSettings {
  useIndependentOdds: boolean;
  activeFootballProvider: 'HIGHLIGHTLY' | 'API_FOOTBALL';
  minStakeGhs: number;
  maxStakeGhs: number;
  maxSelectionsPerSlip: number;
  maxPotentialWinGhs: number;
  realMoneyBettingEnabled: boolean;
  complianceNotice: string;
  maintenance?: MaintenanceStatus;
}

export type CasinoCategoryKey =
  | 'POPULAR'
  | 'SLOTS'
  | 'LIVE_CASINO'
  | 'TABLE_GAMES'
  | 'CRASH_GAMES'
  | 'NEW_GAMES';

export interface CasinoCategoryConfig {
  key: CasinoCategoryKey;
  label: string;
  enabled: boolean;
}

export interface CasinoRoundResult {
  roundId: string;
  outcome: string;
  multiplier?: number | null;
  color?: string | null;
  timestamp: string;
}

export interface CasinoGame {
  id: string;
  slug?: string;
  name: string;
  provider: string;
  category: CasinoCategoryKey;
  thumbnailUrl: string | null;
  supportsDemo: boolean;
  available: boolean;
  rtpPercent?: number;
  feedSource?: 'GAMEDATA365' | 'AGGREGATOR';
  lastResult?: string | null;
  recentResults?: CasinoRoundResult[];
  lastUpdated?: string | null;
}

export interface FootballSyncMeta {
  ok: boolean;
  provider: string;
  providerLabel?: string;
  failoverActive?: boolean;
  status: 'SYNCED' | 'UNCONFIGURED' | 'ERROR';
  message: string;
  fixtureCount?: number;
  liveCount?: number;
  syncedAt: string;
}

export type EGameVertical =
  | 'crash'
  | 'roulette'
  | 'baccarat'
  | 'dragontiger'
  | 'sicbo'
  | 'blackjack'
  | 'gameshows';

export interface EGameRound {
  roundId: string;
  gameId: string;
  gameName: string;
  vertical: EGameVertical;
  result: string;
  multiplier: number | null;
  color: string | null;
  details: string | null;
  timestamp: string | null;
}

export interface EGameFeed {
  id: string;
  slug: string;
  name: string;
  provider: string;
  vertical: EGameVertical;
  verticalLabel: string;
  featuredKey: string | null;
  status: 'LIVE' | 'STALE' | 'UNAVAILABLE';
  latestResult: string | null;
  latestMultiplier: number | null;
  latestTimestamp: string | null;
  recentRounds: EGameRound[];
  rounds24h: number | null;
  historySince: string | null;
  unavailableReason: string | null;
}

export interface EGameFeaturedCoverage {
  key: string;
  name: string;
  vertical: EGameVertical;
  providerHint: string;
  available: boolean;
  matchedGameId: string | null;
  status: 'LIVE' | 'STALE' | 'UNAVAILABLE';
  reason: string | null;
}

export interface EGameVerticalHealth {
  vertical: EGameVertical;
  label: string;
  endpoint: string;
  status: 'CONNECTED' | 'UNSUBSCRIBED' | 'RATE_LIMITED' | 'ERROR' | 'UNCONFIGURED';
  httpStatus: number | null;
  gamesCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface EGameLiveResponse {
  configured: boolean;
  connected: boolean;
  syncedAt: string;
  stale: boolean;
  games: EGameFeed[];
  featuredCoverage: EGameFeaturedCoverage[];
  verticals: EGameVerticalHealth[];
  error: string | null;
}

export interface EGameHistoryResponse {
  ok: boolean;
  vertical: EGameVertical;
  gameId: string;
  rounds: EGameRound[];
  nextCursor: string | null;
  fetchedAt: string;
  stale: boolean;
  error: string | null;
}

export interface EGamePeakRecord {
  timeframe: string;
  gameId: string;
  gameName: string;
  multiplier: number | null;
  result: string;
  timestamp: string | null;
  roundId: string | null;
}

export interface EGameRecordsResponse {
  ok: boolean;
  records: EGamePeakRecord[];
  fetchedAt: string;
  stale: boolean;
  error: string | null;
}

export interface GameData365MonitorStatus {
  configured: boolean;
  connected: boolean;
  status: 'CONNECTED' | 'DEGRADED' | 'RATE_LIMITED' | 'DISCONNECTED' | 'UNCONFIGURED';
  baseUrl: string;
  authHeader: 'X-API-Key';
  envVarName: 'GAMEDATA365_API_KEY';
  lastSuccessfulSyncAt: string | null;
  lastAttemptAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  recentErrors: Array<{ endpoint: string; status: number | null; message: string; at: string }>;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  http429Errors: number;
  cacheHits: number;
  cacheMisses: number;
  dedupedRequests: number;
  cacheHitRate: number;
  rateLimitLimit: number | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  planInfo: Record<string, string | number | boolean | null> | null;
  backoffUntil: string | null;
  activeInFlight: number;
  cachedEntriesCount: number;
  ttlPolicySeconds: {
    live: number;
    history: number;
    records: number;
    meta: number;
  };
  verticals: EGameVerticalHealth[];
}

export type AppView =
  | 'HOME'
  | 'LIVE'
  | 'UPCOMING'
  | 'POPULAR'
  | 'TODAY'
  | 'TOMORROW'
  | 'LEAGUES'
  | 'VIRTUAL'
  | 'EGAMES'
  | 'CASINO'
  | 'MY_BETS'
  | 'HISTORY'
  | 'DEPOSIT'
  | 'WITHDRAW'
  | 'ACCOUNT'
  | 'PROMOTIONS'
  | 'ADMIN'
  | 'SUBADMIN'
  | 'REGISTER';
