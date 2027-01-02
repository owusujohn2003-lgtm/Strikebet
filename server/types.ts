export type UserRole = 'USER' | 'SUB_ADMIN' | 'ADMIN';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'SELF_EXCLUDED';
export type KycStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
export type FixtureCategory = 'FOOTBALL' | 'VIRTUAL' | 'EGAMES';
export type FixtureStatus = 'UPCOMING' | 'LIVE' | 'HT' | 'FT' | 'POSTPONED' | 'CANCELLED';
export type OddsSource = 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
export type FootballProviderCode = 'HIGHLIGHTLY' | 'API_FOOTBALL';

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

export interface UserRecord {
  id: string;
  accountId: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: AccountStatus;
  fullName: string;
  phone: string;
  dateOfBirth: string | null;
  ageVerified: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  verificationCode?: string | null;
  phoneVerificationCode?: string | null;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: string | null;
  kycStatus: KycStatus;
  kycIdType?: string | null;
  kycIdNumberMasked?: string | null;
  dailyDepositLimitGhs: number;
  dailyLossLimitGhs: number;
  selfExcludedUntil: string | null;
  referredBySubAdminId: string | null;
  referralCodeUsed: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WalletRecord {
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

export type LedgerTxType =
  | 'DEPOSIT'
  | 'WITHDRAWAL_HOLD'
  | 'WITHDRAWAL_RELEASE'
  | 'WITHDRAWAL_PAID'
  | 'BET_STAKE'
  | 'BET_WIN'
  | 'BET_CASHOUT'
  | 'BET_REFUND'
  | 'COMMISSION_CREDIT'
  | 'ADMIN_ADJUSTMENT'
  | 'PROMOTIONAL_CREDIT'
  | 'REVERSAL';

export type LedgerTxStatus = 'COMPLETED' | 'PENDING' | 'FAILED' | 'REVERSED';

export interface LedgerTransaction {
  id: string;
  reference: string;
  idempotencyKey: string;
  userId: string;
  userEmail?: string | null;
  type: LedgerTxType;
  status?: LedgerTxStatus;
  direction?: 'CREDIT' | 'DEBIT' | 'NEUTRAL';
  relatedBetId?: string | null;
  adminId?: string | null;
  debitAccount: string;
  creditAccount: string;
  amountGhs: number;
  balanceBeforeGhs: number;
  balanceAfterGhs: number;
  description: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type SecurityAlertType =
  | 'DUPLICATE_BET_SUBMISSION'
  | 'DUPLICATE_PAYOUT_ATTEMPT'
  | 'UNUSUAL_WALLET_CHANGE'
  | 'UNAUTHORIZED_BALANCE_MODIFICATION'
  | 'SUSPICIOUS_REPEATED_TRANSACTION'
  | 'FAILED_SETTLEMENT_ATTEMPT'
  | 'NEGATIVE_BALANCE_ATTEMPT';

export type SecurityAlertSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface FinancialSecurityAlertRecord {
  id: string;
  alertType: SecurityAlertType;
  severity: SecurityAlertSeverity;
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

export interface LeagueRecord {
  id: string;
  externalId?: string;
  provider: 'CATALOG' | FootballProviderCode | 'ADMIN_PUBLISHED';
  name: string;
  country: string;
  category: FixtureCategory;
  badgeCode: string;
  logoUrl?: string | null;
  flagUrl?: string | null;
  season?: number;
  accentColor: string;
  priority: number;
}

export interface TeamRecord {
  id: string;
  externalId?: string;
  provider: 'CATALOG' | FootballProviderCode | 'ADMIN_PUBLISHED';
  name: string;
  shortName: string;
  country: string;
  logoUrl?: string | null;
  founded?: number | null;
  venueName?: string | null;
  venueCity?: string | null;
  venueCapacity?: number | null;
  primaryColor: string;
  secondaryColor: string;
  rating: number;
  avgGoalsScored: number;
  avgGoalsConceded: number;
  recentForm: string;
}

export interface StandingRow {
  leagueId: string;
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
}

export interface PublishedCustomOdds {
  home?: number;
  draw?: number;
  away?: number;
  over25?: number;
  under25?: number;
  bttsYes?: number;
  bttsNo?: number;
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

export interface FixtureRecord {
  id: string;
  internalFixtureId?: string;
  externalId?: string;
  highlightlyFixtureId?: string | null;
  apiFootballFixtureId?: string | null;
  provider: 'CATALOG' | FootballProviderCode | 'ADMIN_PUBLISHED';
  verifiedByProvider?: FootballProviderCode | null;
  providerUpdatedAt?: string | null;
  leagueId: string;
  homeTeamId: string;
  awayTeamId: string;
  category: FixtureCategory;
  kickoffAt: string;
  status: FixtureStatus;
  statusShort?: string | null;
  statusLong?: string | null;
  minute: number;
  homeScore: number;
  awayScore: number;
  popular: boolean;
  h2hHomeEdge: number;
  venue: string;
  venueCity?: string | null;
  referee?: string | null;
  season?: number | null;
  round?: string | null;
  publishedByUserId?: string | null;
  publishedByEmail?: string | null;
  publishedByRole?: UserRole | null;
  customOdds?: PublishedCustomOdds | null;
  goalSchedule?: PublishedGoalSchedule | null;
  statistics?: Array<{ label: string; home: string | number; away: string | number }>;
  events: Array<{
    minute: number;
    extraMinute?: number | null;
    team: 'HOME' | 'AWAY';
    type: 'GOAL' | 'YELLOW' | 'RED' | 'SUB' | 'VAR' | 'OTHER';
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
  updatedAt: string;
}

export interface PublishedGamesPayload {
  leagues: LeagueRecord[];
  teams: TeamRecord[];
  fixtures: FixtureRecord[];
}

export interface MarketConfig {
  key: MarketKey;
  label: string;
  enabled: boolean;
  marginPercent: number;
  minOdds: number;
  maxOdds: number;
}

export interface ComputedOddSelection {
  selectionKey: string;
  selectionLabel: string;
  odds: number;
  probability: number;
  fairOdds: number;
  source: OddsSource;
}

export interface ComputedMarket {
  marketKey: MarketKey;
  marketLabel: string;
  marginPercent: number;
  source: OddsSource;
  selections: ComputedOddSelection[];
}

export interface BetSelectionRecord {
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
  marketKey: MarketKey;
  marketLabel: string;
  selectionKey: string;
  selectionLabel: string;
  oddsTaken: number;
  oddsSource: OddsSource;
  status: 'PENDING' | 'RUNNING' | 'WON' | 'LOST' | 'VOID';
  voidReason?: string | null;
  finalScore?: string | null;
  settledAt?: string | null;
}

export type SystemBetType =
  | 'TRIXIE'
  | 'PATENT'
  | 'YANKEE'
  | 'LUCKY_15'
  | 'HEINZ'
  | 'SUPER_HEINZ'
  | 'GOLIATH';

export interface BetRecord {
  id: string;
  reference: string;
  bookingCode?: string | null;
  idempotencyKey: string;
  userId: string;
  subAdminId: string | null;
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
  selections: BetSelectionRecord[];
  settledAt: string | null;
  winCelebratedAt?: string | null;
  createdAt: string;
}

export interface BetSlipRecord {
  id: string;
  userId: string;
  betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
  stakeGhs: number;
  combinedOdds: number;
  potentialWinGhs: number;
  selections: BetSelectionRecord[];
  status: 'OPEN' | 'BOOKED' | 'ACCEPTED' | 'EXPIRED';
  createdAt: string;
  updatedAt: string;
}

export interface BookingCodeRecord {
  id: string;
  code: string;
  slipId: string | null;
  idempotencyKey?: string;
  userId: string;
  betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
  stakeGhs: number;
  combinedOdds: number;
  potentialReturnGhs: number;
  selections: BetSelectionRecord[];
  status: 'BOOKED' | 'ACCEPTED' | 'EXPIRED';
  linkedBetId: string | null;
  linkedBetReference?: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface BetHistoryRecord {
  id: string;
  betId: string;
  userId: string;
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
  selections: BetSelectionRecord[];
  settledAt: string;
}

export interface CashoutRequestRecord {
  id: string;
  betId: string;
  userId: string;
  idempotencyKey: string;
  requestedAmountGhs: number | null;
  providerQuoteGhs: number | null;
  status: 'UNAVAILABLE' | 'REJECTED' | 'PENDING' | 'COMPLETED';
  providerNote: string;
  createdAt: string;
}

export interface BetStatusHistoryRecord {
  id: string;
  betId: string;
  previousStatus: string | null;
  newStatus: string;
  actorUserId: string | null;
  actorEmail: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CashoutOfferRecord {
  id: string;
  betId: string;
  userId: string;
  offeredAmountPesewas: number;
  offeredAmountGhs: number;
  maxQuotePesewas: number;
  maxQuoteGhs: number;
  pricingMarginPercent: number;
  pricingSnapshot: Record<string, unknown>;
  status: 'ACTIVE' | 'ACCEPTED' | 'EXPIRED' | 'REJECTED';
  expiresAt: string;
  createdAt: string;
}

export interface CashoutTransactionRecord {
  id: string;
  offerId: string | null;
  betId: string;
  userId: string;
  idempotencyKey: string;
  amountPesewas: number;
  amountGhs: number;
  maxQuotePesewas: number;
  isPartial: boolean;
  walletTxId: string | null;
  status: 'COMPLETED' | 'FAILED';
  createdAt: string;
}

export interface BetAuditLogRecord {
  id: string;
  betId: string;
  userId: string | null;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  reason: string;
  beforeState: Record<string, unknown>;
  afterState: Record<string, unknown>;
  createdAt: string;
}

export type PaymentProviderCode =
  | 'PAYSTACK'
  | 'HUBTEL'
  | 'EXPRESSPAY'
  | 'FLUTTERWAVE'
  | 'KORA'
  | 'BLUEPAY'
  | 'MARKUP_PAY'
  | 'TELECEL_CASH'
  | 'MTN_MOMO'
  | 'AIRTELTIGO_MONEY';

export interface PaymentProviderConfig {
  code: PaymentProviderCode;
  name: string;
  category: 'AGGREGATOR' | 'MOBILE_MONEY';
  enabled: boolean;
  mode: 'SANDBOX' | 'LIVE';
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

export interface DepositRecord {
  id: string;
  reference: string;
  idempotencyKey: string;
  userId: string;
  providerCode: PaymentProviderCode;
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
  providerCode: PaymentProviderCode;
  amountGhs: number;
  accountDetails: string;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'PAID';
  reviewedBy: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface WebhookEventRecord {
  id: string;
  providerCode: PaymentProviderCode;
  eventType: string;
  reference: string | null;
  signatureValid: boolean;
  payload: Record<string, unknown>;
  processingStatus: 'PROCESSED' | 'DUPLICATE' | 'REJECTED' | 'ERROR';
  note: string;
  createdAt: string;
}

export interface SubAdminRecord {
  userId: string;
  referralCode: string;
  status: 'ACTIVE' | 'SUSPENDED';
  permissions: string[];
  platformSharePercent: number;
  agentSharePercent: number;
  createdAt: string;
}

export interface CommissionRecord {
  id: string;
  subAdminId: string;
  userId: string;
  betId: string;
  betReference: string;
  eligibleAmountGhs: number;
  platformShareGhs: number;
  agentShareGhs: number;
  status: 'ACCRUED' | 'PAID';
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string | null;
  category: 'DEPOSIT' | 'WITHDRAWAL' | 'BET' | 'VERIFICATION' | 'PROMO' | 'ADMIN';
  title: string;
  message: string;
  readBy: string[];
  createdAt: string;
}

export interface PromotionRecord {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  code: string;
  category: 'WELCOME' | 'ACCA' | 'CASHBACK' | 'SPECIAL';
  minStakeGhs: number;
  active: boolean;
  endsAt: string;
}

export interface SupportTicketRecord {
  id: string;
  userId: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  adminReply: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoginHistoryRecord {
  id: string;
  userId: string;
  ipAddress: string;
  userAgent: string;
  success: boolean;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string | null;
  details: string;
  createdAt: string;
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

export interface PlatformSettings {
  siteName: string;
  ownerEmail?: string;
  platformSharePercent?: number;
  agentSharePercent?: number;
  activeFootballProvider: FootballProviderCode;
  useIndependentOdds: boolean;
  realMoneyBettingEnabled: boolean;
  sandboxTestingDisabled?: boolean;
  ghanaLicenseVerified: boolean;
  markupPayApproved?: boolean;
  mtnMomoApproved?: boolean;
  ghanaLicenseNumber?: string;
  paymentApprovalNote?: string;
  paymentApprovalUpdatedAt?: string | null;
  requireKycForWithdrawals: boolean;
  minStakeGhs: number;
  maxStakeGhs: number;
  maxSelectionsPerSlip: number;
  maxPotentialWinGhs: number;
  globalMarginPercent: number;
  complianceNotice: string;
  depositsLocked?: boolean;
  withdrawalsLocked?: boolean;
  depositsMaintenanceMessage?: string;
  withdrawalsMaintenanceMessage?: string;
  maintenanceUpdatedAt?: string | null;
  maintenanceUpdatedBy?: string | null;
  casinoCategories?: CasinoCategoryConfig[];
  subAdminPayoutWhatsappUrl?: string;
  subAdminPayoutContactName?: string;
  subAdminPayoutNote?: string;
  subAdminPayoutUpdatedAt?: string | null;
  subAdminSalesResetAt?: Record<string, string>;
  assignedGroupWithdrawalRestrictions?: Record<string, AssignedGroupWithdrawalRestriction>;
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

export type WithdrawalAccessStatus = 'ACTIVE' | 'RESTRICTED';
export type WithdrawalRestrictionType = 'TEMPORARY' | 'MANUAL_REVIEW';
export type WithdrawalRestrictionAction = 'RESTRICTED' | 'DISCLAIMER_UPDATED' | 'RESTORED';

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

export interface AppStoreData {
  users: UserRecord[];
  wallets: WalletRecord[];
  transactions: LedgerTransaction[];
  leagues: LeagueRecord[];
  teams: TeamRecord[];
  standings: StandingRow[];
  fixtures: FixtureRecord[];
  markets: MarketConfig[];
  bets: BetRecord[];
  betSlips?: BetSlipRecord[];
  bookingCodes?: BookingCodeRecord[];
  betHistory?: BetHistoryRecord[];
  cashoutRequests?: CashoutRequestRecord[];
  paymentProviders: PaymentProviderConfig[];
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  withdrawalRestrictions?: WithdrawalRestrictionRecord[];
  withdrawalRestrictionHistory?: WithdrawalRestrictionHistoryRecord[];
  webhookEvents: WebhookEventRecord[];
  subAdmins: SubAdminRecord[];
  commissions: CommissionRecord[];
  notifications: NotificationRecord[];
  promotions: PromotionRecord[];
  supportTickets: SupportTicketRecord[];
  loginHistory: LoginHistoryRecord[];
  auditLogs: AuditLogRecord[];
  securityAlerts?: FinancialSecurityAlertRecord[];
  settings: PlatformSettings;
}
