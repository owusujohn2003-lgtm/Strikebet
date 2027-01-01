import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  uid: text('uid').unique(),
  accountId: text('account_id').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('USER'),
  status: text('status').notNull().default('ACTIVE'),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull().default(''),
  dateOfBirth: text('date_of_birth'),
  ageVerified: boolean('age_verified').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(false),
  phoneVerified: boolean('phone_verified').notNull().default(false),
  verificationCode: text('verification_code'),
  phoneVerificationCode: text('phone_verification_code'),
  resetTokenHash: text('reset_token_hash'),
  resetTokenExpiresAt: text('reset_token_expires_at'),
  kycStatus: text('kyc_status').notNull().default('UNVERIFIED'),
  kycIdType: text('kyc_id_type'),
  kycIdNumberMasked: text('kyc_id_number_masked'),
  dailyDepositLimitGhs: numeric('daily_deposit_limit_ghs', { precision: 14, scale: 2 })
    .notNull()
    .default('5000.00'),
  dailyLossLimitGhs: numeric('daily_loss_limit_ghs', { precision: 14, scale: 2 })
    .notNull()
    .default('2000.00'),
  selfExcludedUntil: text('self_excluded_until'),
  referredBySubAdminId: text('referred_by_sub_admin_id'),
  referralCodeUsed: text('referral_code_used'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const wallets = pgTable(
  'wallets',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull().default('GHS'),
    availableBalance: numeric('available_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    pendingBalance: numeric('pending_balance', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    totalDeposits: numeric('total_deposits', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    totalWithdrawals: numeric('total_withdrawals', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    totalStakes: numeric('total_stakes', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    totalWinnings: numeric('total_winnings', { precision: 14, scale: 2 })
      .notNull()
      .default('0.00'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('chk_wallets_available_non_negative', sql`${table.availableBalance} >= 0`),
    check('chk_wallets_pending_non_negative', sql`${table.pendingBalance} >= 0`),
  ]
);

export const transactions = pgTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userEmail: text('user_email'),
    type: text('type').notNull(),
    status: text('status').notNull().default('COMPLETED'),
    direction: text('direction').notNull().default('CREDIT'),
    relatedBetId: text('related_bet_id'),
    adminId: text('admin_id'),
    debitAccount: text('debit_account').notNull(),
    creditAccount: text('credit_account').notNull(),
    amountGhs: numeric('amount_ghs', { precision: 14, scale: 2 }).notNull(),
    balanceBeforeGhs: numeric('balance_before_ghs', { precision: 14, scale: 2 }).notNull(),
    balanceAfterGhs: numeric('balance_after_ghs', { precision: 14, scale: 2 }).notNull(),
    description: text('description').notNull(),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_transactions_user_created').on(table.userId, table.createdAt),
    index('idx_transactions_type').on(table.type),
    index('idx_transactions_related_bet').on(table.relatedBetId),
  ]
);

export const leagues = pgTable('leagues', {
  id: text('id').primaryKey(),
  externalId: text('external_id'),
  provider: text('provider').notNull().default('CATALOG'),
  name: text('name').notNull(),
  country: text('country').notNull(),
  category: text('category').notNull(),
  badgeCode: text('badge_code').notNull(),
  accentColor: text('accent_color').notNull(),
  priority: integer('priority').notNull().default(100),
});

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  externalId: text('external_id'),
  provider: text('provider').notNull().default('CATALOG'),
  name: text('name').notNull(),
  shortName: text('short_name').notNull(),
  country: text('country').notNull(),
  primaryColor: text('primary_color').notNull(),
  secondaryColor: text('secondary_color').notNull(),
  rating: numeric('rating', { precision: 6, scale: 2 }).notNull().default('1500.00'),
  avgGoalsScored: numeric('avg_goals_scored', { precision: 5, scale: 2 }).notNull().default('1.40'),
  avgGoalsConceded: numeric('avg_goals_conceded', { precision: 5, scale: 2 })
    .notNull()
    .default('1.20'),
  recentForm: text('recent_form').notNull().default('WDLWW'),
});

export const standings = pgTable('standings', {
  id: serial('id').primaryKey(),
  leagueId: text('league_id')
    .notNull()
    .references(() => leagues.id, { onDelete: 'cascade' }),
  teamId: text('team_id')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  played: integer('played').notNull().default(0),
  won: integer('won').notNull().default(0),
  drawn: integer('drawn').notNull().default(0),
  lost: integer('lost').notNull().default(0),
  gf: integer('gf').notNull().default(0),
  ga: integer('ga').notNull().default(0),
  points: integer('points').notNull().default(0),
});

export const fixtures = pgTable('fixtures', {
  id: text('id').primaryKey(),
  externalId: text('external_id'),
  provider: text('provider').notNull().default('CATALOG'),
  leagueId: text('league_id')
    .notNull()
    .references(() => leagues.id, { onDelete: 'cascade' }),
  homeTeamId: text('home_team_id')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  awayTeamId: text('away_team_id')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  category: text('category').notNull(),
  kickoffAt: text('kickoff_at').notNull(),
  status: text('status').notNull().default('UPCOMING'),
  minute: integer('minute').notNull().default(0),
  homeScore: integer('home_score').notNull().default(0),
  awayScore: integer('away_score').notNull().default(0),
  popular: boolean('popular').notNull().default(false),
  h2hHomeEdge: numeric('h2h_home_edge', { precision: 5, scale: 3 }).notNull().default('0.000'),
  venue: text('venue').notNull().default(''),
  events: jsonb('events').notNull().default([]),
  externalBookmakerOdds: jsonb('external_bookmaker_odds'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const markets = pgTable('markets', {
  key: text('key').primaryKey(),
  label: text('label').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  marginPercent: numeric('margin_percent', { precision: 5, scale: 2 }).notNull().default('6.00'),
  minOdds: numeric('min_odds', { precision: 6, scale: 2 }).notNull().default('1.05'),
  maxOdds: numeric('max_odds', { precision: 8, scale: 2 }).notNull().default('250.00'),
});

export const bets = pgTable(
  'bets',
  {
    id: text('id').primaryKey(),
    reference: text('reference').notNull().unique(),
    bookingCode: text('booking_code'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subAdminId: text('sub_admin_id'),
    betType: text('bet_type').notNull(),
    mode: text('mode').notNull().default('SANDBOX'),
    stakeGhs: numeric('stake_ghs', { precision: 14, scale: 2 }).notNull(),
    combinedOdds: numeric('combined_odds', { precision: 12, scale: 4 }).notNull(),
    potentialWinGhs: numeric('potential_win_ghs', { precision: 14, scale: 2 }).notNull(),
    actualPayoutGhs: numeric('actual_payout_ghs', { precision: 14, scale: 2 }).default('0.00'),
    profitGhs: numeric('profit_ghs', { precision: 14, scale: 2 }).default('0.00'),
    cashedOutAmountGhs: numeric('cashed_out_amount_ghs', { precision: 14, scale: 2 }),
    isPartialCashout: boolean('is_partial_cashout').notNull().default(false),
    voidReason: text('void_reason'),
    settlementError: text('settlement_error'),
    cashoutLockedAt: timestamp('cashout_locked_at', { withTimezone: true }),
    status: text('status').notNull().default('PENDING'),
    settledAt: text('settled_at'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bets_user_status').on(table.userId, table.status),
    index('idx_bets_created_at').on(table.createdAt),
    index('idx_bets_status').on(table.status),
  ]
);

export const betSelections = pgTable(
  'bet_selections',
  {
    id: serial('id').primaryKey(),
    betId: text('bet_id')
      .notNull()
      .references(() => bets.id, { onDelete: 'cascade' }),
    fixtureId: text('fixture_id').notNull(),
    matchLabel: text('match_label').notNull(),
    homeTeam: text('home_team'),
    awayTeam: text('away_team'),
    homeTeamLogo: text('home_team_logo'),
    awayTeamLogo: text('away_team_logo'),
    leagueName: text('league_name').notNull(),
    kickoffAt: text('kickoff_at'),
    marketKey: text('market_key').notNull(),
    marketLabel: text('market_label').notNull(),
    selectionKey: text('selection_key').notNull(),
    selectionLabel: text('selection_label').notNull(),
    oddsTaken: numeric('odds_taken', { precision: 8, scale: 2 }).notNull(),
    oddsSource: text('odds_source').notNull(),
    status: text('status').notNull().default('PENDING'),
    voidReason: text('void_reason'),
    finalScore: text('final_score'),
    settledAt: text('settled_at'),
  },
  (table) => [
    index('idx_bet_selections_bet_id').on(table.betId),
    index('idx_bet_selections_fixture_id').on(table.fixtureId),
  ]
);

export const betSlips = pgTable('bet_slips', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  betType: text('bet_type').notNull().default('MULTIPLE'),
  stakeGhs: numeric('stake_ghs', { precision: 14, scale: 2 }).notNull().default('0.00'),
  combinedOdds: numeric('combined_odds', { precision: 12, scale: 4 }).notNull().default('1.0000'),
  potentialWinGhs: numeric('potential_win_ghs', { precision: 14, scale: 2 }).notNull().default('0.00'),
  selections: jsonb('selections').notNull().default([]),
  status: text('status').notNull().default('OPEN'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bookingCodes = pgTable('booking_codes', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  slipId: text('slip_id').references(() => betSlips.id, { onDelete: 'set null' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  betType: text('bet_type').notNull().default('MULTIPLE'),
  stakeGhs: numeric('stake_ghs', { precision: 14, scale: 2 }).notNull().default('0.00'),
  combinedOdds: numeric('combined_odds', { precision: 12, scale: 4 }).notNull(),
  potentialReturnGhs: numeric('potential_return_ghs', { precision: 14, scale: 2 }).notNull(),
  selections: jsonb('selections').notNull().default([]),
  status: text('status').notNull().default('BOOKED'),
  linkedBetId: text('linked_bet_id'),
  expiresAt: text('expires_at'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const acceptedBets = pgTable('accepted_bets', {
  id: text('id').primaryKey(),
  betId: text('bet_id')
    .notNull()
    .references(() => bets.id, { onDelete: 'cascade' }),
  bookingCode: text('booking_code'),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  reference: text('reference').notNull().unique(),
  mode: text('mode').notNull().default('SANDBOX'),
  betType: text('bet_type').notNull(),
  stakeGhs: numeric('stake_ghs', { precision: 14, scale: 2 }).notNull(),
  combinedOdds: numeric('combined_odds', { precision: 12, scale: 4 }).notNull(),
  potentialReturnGhs: numeric('potential_return_ghs', { precision: 14, scale: 2 }).notNull(),
  status: text('status').notNull().default('PENDING'),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).defaultNow().notNull(),
});

export const betHistory = pgTable(
  'bet_history',
  {
    id: text('id').primaryKey(),
    betId: text('bet_id')
      .notNull()
      .references(() => bets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reference: text('reference').notNull(),
    bookingCode: text('booking_code'),
    betType: text('bet_type').notNull(),
    mode: text('mode').notNull(),
    outcome: text('outcome').notNull(),
    stakeGhs: numeric('stake_ghs', { precision: 14, scale: 2 }).notNull(),
    combinedOdds: numeric('combined_odds', { precision: 12, scale: 4 }).notNull(),
    finalReturnGhs: numeric('final_return_ghs', { precision: 14, scale: 2 }).notNull().default('0.00'),
    profitGhs: numeric('profit_ghs', { precision: 14, scale: 2 }).notNull().default('0.00'),
    voidReason: text('void_reason'),
    selectionsSnapshot: jsonb('selections_snapshot').notNull().default([]),
    settledAt: timestamp('settled_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bet_history_user_outcome').on(table.userId, table.outcome),
    index('idx_bet_history_bet_id').on(table.betId),
  ]
);

export const cashoutRequests = pgTable('cashout_requests', {
  id: text('id').primaryKey(),
  betId: text('bet_id')
    .notNull()
    .references(() => bets.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  requestedAmountGhs: numeric('requested_amount_ghs', { precision: 14, scale: 2 }),
  providerQuoteGhs: numeric('provider_quote_ghs', { precision: 14, scale: 2 }),
  status: text('status').notNull().default('UNAVAILABLE'),
  providerNote: text('provider_note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const betStatusHistory = pgTable(
  'bet_status_history',
  {
    id: text('id').primaryKey(),
    betId: text('bet_id')
      .notNull()
      .references(() => bets.id, { onDelete: 'cascade' }),
    previousStatus: text('previous_status'),
    newStatus: text('new_status').notNull(),
    actorUserId: text('actor_user_id'),
    actorEmail: text('actor_email').notNull().default('SYSTEM'),
    reason: text('reason').notNull().default(''),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bet_status_history_bet_id').on(table.betId),
    index('idx_bet_status_history_created_at').on(table.createdAt),
  ]
);

export const matchResults = pgTable(
  'match_results',
  {
    fixtureId: text('fixture_id').primaryKey(),
    externalId: text('external_id'),
    provider: text('provider').notNull().default('CATALOG'),
    homeTeam: text('home_team').notNull(),
    awayTeam: text('away_team').notNull(),
    homeScore: integer('home_score').notNull().default(0),
    awayScore: integer('away_score').notNull().default(0),
    halftimeHomeScore: integer('halftime_home_score'),
    halftimeAwayScore: integer('halftime_away_score'),
    matchStatus: text('match_status').notNull(),
    statusDetail: text('status_detail'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_match_results_status').on(table.matchStatus)]
);

export const marketSettlements = pgTable(
  'market_settlements',
  {
    id: text('id').primaryKey(),
    fixtureId: text('fixture_id').notNull(),
    marketKey: text('market_key').notNull(),
    selectionKey: text('selection_key').notNull(),
    outcome: text('outcome').notNull(),
    voidReason: text('void_reason'),
    resultScore: text('result_score'),
    settledAt: timestamp('settled_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_market_settlements_fixture_market_sel').on(
      table.fixtureId,
      table.marketKey,
      table.selectionKey
    ),
    index('idx_market_settlements_fixture').on(table.fixtureId),
  ]
);

export const cashoutOffers = pgTable(
  'cashout_offers',
  {
    id: text('id').primaryKey(),
    betId: text('bet_id')
      .notNull()
      .references(() => bets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    offeredAmountPesewas: integer('offered_amount_pesewas').notNull(),
    offeredAmountGhs: numeric('offered_amount_ghs', { precision: 14, scale: 2 }).notNull(),
    maxQuotePesewas: integer('max_quote_pesewas').notNull(),
    maxQuoteGhs: numeric('max_quote_ghs', { precision: 14, scale: 2 }).notNull(),
    pricingMarginPercent: numeric('pricing_margin_percent', { precision: 5, scale: 2 })
      .notNull()
      .default('6.00'),
    pricingSnapshot: jsonb('pricing_snapshot').notNull().default({}),
    status: text('status').notNull().default('ACTIVE'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_cashout_offers_bet_id').on(table.betId),
    index('idx_cashout_offers_user_id').on(table.userId),
    index('idx_cashout_offers_expires_at').on(table.expiresAt),
  ]
);

export const cashoutTransactions = pgTable(
  'cashout_transactions',
  {
    id: text('id').primaryKey(),
    offerId: text('offer_id').references(() => cashoutOffers.id, { onDelete: 'set null' }),
    betId: text('bet_id')
      .notNull()
      .unique()
      .references(() => bets.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    amountPesewas: integer('amount_pesewas').notNull(),
    amountGhs: numeric('amount_ghs', { precision: 14, scale: 2 }).notNull(),
    maxQuotePesewas: integer('max_quote_pesewas').notNull(),
    isPartial: boolean('is_partial').notNull().default(false),
    walletTxId: text('wallet_tx_id'),
    status: text('status').notNull().default('COMPLETED'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_cashout_transactions_user_id').on(table.userId),
    index('idx_cashout_transactions_created_at').on(table.createdAt),
  ]
);

export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    betId: text('bet_id'),
    reference: text('reference').notNull().unique(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    txType: text('tx_type').notNull(),
    amountPesewas: integer('amount_pesewas').notNull(),
    amountGhs: numeric('amount_ghs', { precision: 14, scale: 2 }).notNull(),
    balanceBeforePesewas: integer('balance_before_pesewas').notNull(),
    balanceAfterPesewas: integer('balance_after_pesewas').notNull(),
    description: text('description').notNull(),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_wallet_transactions_user_id').on(table.userId),
    index('idx_wallet_transactions_bet_id').on(table.betId),
    index('idx_wallet_transactions_created_at').on(table.createdAt),
  ]
);

export const betAuditLogs = pgTable(
  'bet_audit_logs',
  {
    id: text('id').primaryKey(),
    betId: text('bet_id')
      .notNull()
      .references(() => bets.id, { onDelete: 'cascade' }),
    userId: text('user_id'),
    actorUserId: text('actor_user_id'),
    actorEmail: text('actor_email').notNull().default('SYSTEM'),
    actorRole: text('actor_role').notNull().default('SYSTEM'),
    action: text('action').notNull(),
    reason: text('reason').notNull().default(''),
    beforeState: jsonb('before_state').notNull().default({}),
    afterState: jsonb('after_state').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bet_audit_logs_bet_id').on(table.betId),
    index('idx_bet_audit_logs_created_at').on(table.createdAt),
  ]
);

export const paymentProviders = pgTable('payment_providers', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  mode: text('mode').notNull().default('SANDBOX'),
  supportsDirectInit: boolean('supports_direct_init').notNull().default(true),
  supportsWebhook: boolean('supports_webhook').notNull().default(true),
  minDepositGhs: numeric('min_deposit_ghs', { precision: 12, scale: 2 }).notNull().default('5.00'),
  maxDepositGhs: numeric('max_deposit_ghs', { precision: 12, scale: 2 })
    .notNull()
    .default('50000.00'),
  minWithdrawGhs: numeric('min_withdraw_ghs', { precision: 12, scale: 2 })
    .notNull()
    .default('20.00'),
  maxWithdrawGhs: numeric('max_withdraw_ghs', { precision: 12, scale: 2 })
    .notNull()
    .default('25000.00'),
  docsUrl: text('docs_url').notNull().default(''),
  envKeys: jsonb('env_keys').notNull().default([]),
  notes: text('notes').notNull().default(''),
});

export const deposits = pgTable('deposits', {
  id: text('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  providerCode: text('provider_code').notNull(),
  mode: text('mode').notNull().default('SANDBOX'),
  amountGhs: numeric('amount_ghs', { precision: 14, scale: 2 }).notNull(),
  phone: text('phone').notNull().default(''),
  status: text('status').notNull().default('PENDING'),
  providerReference: text('provider_reference'),
  checkoutUrl: text('checkout_url'),
  statusMessage: text('status_message').notNull().default(''),
  verifiedAt: text('verified_at'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const withdrawals = pgTable('withdrawals', {
  id: text('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  providerCode: text('provider_code').notNull(),
  amountGhs: numeric('amount_ghs', { precision: 14, scale: 2 }).notNull(),
  accountDetails: text('account_details').notNull(),
  status: text('status').notNull().default('PENDING_REVIEW'),
  reviewedBy: text('reviewed_by'),
  reviewNote: text('review_note'),
  reviewedAt: text('reviewed_at'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const webhookEvents = pgTable('webhook_events', {
  id: text('id').primaryKey(),
  providerCode: text('provider_code').notNull(),
  eventType: text('event_type').notNull(),
  reference: text('reference'),
  signatureValid: boolean('signature_valid').notNull(),
  payload: jsonb('payload').notNull().default({}),
  processingStatus: text('processing_status').notNull(),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subAdmins = pgTable('sub_admins', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  referralCode: text('referral_code').notNull().unique(),
  status: text('status').notNull().default('ACTIVE'),
  permissions: jsonb('permissions').notNull().default([]),
  platformSharePercent: numeric('platform_share_percent', { precision: 5, scale: 2 })
    .notNull()
    .default('30.00'),
  agentSharePercent: numeric('agent_share_percent', { precision: 5, scale: 2 })
    .notNull()
    .default('70.00'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const commissions = pgTable('commissions', {
  id: text('id').primaryKey(),
  subAdminId: text('sub_admin_id').notNull(),
  userId: text('user_id').notNull(),
  betId: text('bet_id').notNull(),
  betReference: text('bet_reference').notNull(),
  eligibleAmountGhs: numeric('eligible_amount_ghs', { precision: 14, scale: 2 }).notNull(),
  platformShareGhs: numeric('platform_share_ghs', { precision: 14, scale: 2 }).notNull(),
  agentShareGhs: numeric('agent_share_ghs', { precision: 14, scale: 2 }).notNull(),
  status: text('status').notNull().default('ACCRUED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  category: text('category').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  readBy: jsonb('read_by').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const promotions = pgTable('promotions', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  description: text('description').notNull(),
  code: text('code').notNull().unique(),
  category: text('category').notNull(),
  minStakeGhs: numeric('min_stake_ghs', { precision: 12, scale: 2 }).notNull().default('5.00'),
  active: boolean('active').notNull().default(true),
  endsAt: text('ends_at').notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('OPEN'),
  adminReply: text('admin_reply'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const loginHistory = pgTable('login_history', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  ipAddress: text('ip_address').notNull(),
  userAgent: text('user_agent').notNull(),
  success: boolean('success').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorUserId: text('actor_user_id'),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  details: text('details').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const platformState = pgTable('platform_state', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const financialSecurityAlerts = pgTable(
  'financial_security_alerts',
  {
    id: text('id').primaryKey(),
    alertType: text('alert_type').notNull(),
    severity: text('severity').notNull().default('HIGH'),
    userId: text('user_id'),
    userEmail: text('user_email'),
    actorUserId: text('actor_user_id'),
    actorEmail: text('actor_email'),
    relatedEntityId: text('related_entity_id'),
    title: text('title').notNull(),
    details: text('details').notNull(),
    metadata: jsonb('metadata').notNull().default({}),
    status: text('status').notNull().default('OPEN'),
    resolvedBy: text('resolved_by'),
    resolvedAt: text('resolved_at'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_fin_sec_alerts_status_created').on(table.status, table.createdAt),
    index('idx_fin_sec_alerts_type').on(table.alertType),
  ]
);

export const withdrawalRestrictions = pgTable(
  'withdrawal_restrictions',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    userEmail: text('user_email').notNull(),
    userAccountId: text('user_account_id').notNull().default(''),
    userFullName: text('user_full_name').notNull().default(''),
    status: text('status').notNull().default('ACTIVE'),
    restrictionType: text('restriction_type').notNull().default('MANUAL_REVIEW'),
    reason: text('reason').notNull().default(''),
    disclaimerMessage: text('disclaimer_message').notNull().default(''),
    restrictedByUserId: text('restricted_by_user_id'),
    restrictedByEmail: text('restricted_by_email'),
    restrictedByRole: text('restricted_by_role'),
    restrictedAt: text('restricted_at'),
    updatedByUserId: text('updated_by_user_id'),
    updatedByEmail: text('updated_by_email'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    restoredByUserId: text('restored_by_user_id'),
    restoredByEmail: text('restored_by_email'),
    restoredByRole: text('restored_by_role'),
    restoredAt: text('restored_at'),
    resolutionNote: text('resolution_note'),
  },
  (table) => [
    index('idx_withdrawal_restrictions_status').on(table.status),
    index('idx_withdrawal_restrictions_email').on(table.userEmail),
  ]
);

export const withdrawalRestrictionHistory = pgTable(
  'withdrawal_restriction_history',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userEmail: text('user_email').notNull(),
    userAccountId: text('user_account_id').notNull().default(''),
    userFullName: text('user_full_name').notNull().default(''),
    action: text('action').notNull(),
    previousStatus: text('previous_status').notNull(),
    newStatus: text('new_status').notNull(),
    restrictionType: text('restriction_type').notNull().default('MANUAL_REVIEW'),
    reason: text('reason').notNull().default(''),
    disclaimerMessage: text('disclaimer_message').notNull().default(''),
    resolutionNote: text('resolution_note'),
    restrictedByUserId: text('restricted_by_user_id'),
    restrictedByEmail: text('restricted_by_email'),
    restrictedByRole: text('restricted_by_role'),
    restrictedAt: text('restricted_at'),
    restoredByUserId: text('restored_by_user_id'),
    restoredByEmail: text('restored_by_email'),
    restoredByRole: text('restored_by_role'),
    restoredAt: text('restored_at'),
    actorUserId: text('actor_user_id').notNull(),
    actorEmail: text('actor_email').notNull(),
    actorRole: text('actor_role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_wr_history_user_created').on(table.userId, table.createdAt),
    index('idx_wr_history_created').on(table.createdAt),
  ]
);
