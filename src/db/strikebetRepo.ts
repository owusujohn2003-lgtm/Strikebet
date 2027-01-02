import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { createPool, getDb, isDatabaseConfigured } from './index.ts';
import {
  acceptedBets,
  auditLogs,
  betAuditLogs,
  betHistory,
  betSelections,
  betSlips,
  betStatusHistory,
  bets,
  bookingCodes,
  cashoutOffers,
  cashoutRequests,
  cashoutTransactions,
  commissions,
  deposits,
  fixtures,
  leagues,
  loginHistory,
  marketSettlements,
  markets,
  matchResults,
  notifications,
  paymentProviders,
  platformState,
  promotions,
  standings,
  subAdmins,
  supportTickets,
  teams,
  transactions,
  users,
  walletTransactions,
  wallets,
  webhookEvents,
  withdrawalRestrictionHistory,
  withdrawalRestrictions,
  withdrawals,
} from './schema.ts';
import type {
  AppStoreData,
  AuditLogRecord,
  BetAuditLogRecord,
  BetHistoryRecord,
  BetRecord,
  BetStatusHistoryRecord,
  BookingCodeRecord,
  CashoutOfferRecord,
  CashoutRequestRecord,
  CashoutTransactionRecord,
  CommissionRecord,
  DepositRecord,
  LedgerTransaction,
  PlatformSettings,
  PublishedGamesPayload,
  SubAdminRecord,
  UserRecord,
  UserRole,
  WalletRecord,
  WebhookEventRecord,
  WithdrawalAccessStatus,
  WithdrawalRecord,
  WithdrawalRestrictionAction,
  WithdrawalRestrictionHistoryRecord,
  WithdrawalRestrictionRecord,
  WithdrawalRestrictionType,
} from '../../server/types.ts';

function isSqlConfigured(): boolean {
  return isDatabaseConfigured();
}

function mapSqlUserRow(u: typeof users.$inferSelect): UserRecord {
  return {
    id: u.id,
    accountId: u.accountId,
    email: u.email,
    passwordHash: u.passwordHash,
    role: u.role as UserRecord['role'],
    status: u.status as UserRecord['status'],
    fullName: u.fullName,
    phone: u.phone,
    dateOfBirth: u.dateOfBirth,
    ageVerified: u.ageVerified,
    emailVerified: u.emailVerified,
    phoneVerified: u.phoneVerified,
    verificationCode: u.verificationCode,
    phoneVerificationCode: u.phoneVerificationCode,
    resetTokenHash: u.resetTokenHash,
    resetTokenExpiresAt: u.resetTokenExpiresAt,
    kycStatus: u.kycStatus as UserRecord['kycStatus'],
    kycIdType: u.kycIdType,
    kycIdNumberMasked: u.kycIdNumberMasked,
    dailyDepositLimitGhs: Number(u.dailyDepositLimitGhs),
    dailyLossLimitGhs: Number(u.dailyLossLimitGhs),
    selfExcludedUntil: u.selfExcludedUntil,
    referredBySubAdminId: u.referredBySubAdminId,
    referralCodeUsed: u.referralCodeUsed,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}

function mapSqlWalletRow(w: typeof wallets.$inferSelect): WalletRecord {
  return {
    userId: w.userId,
    currency: 'GHS',
    availableBalance: Number(w.availableBalance),
    pendingBalance: Number(w.pendingBalance),
    totalDeposits: Number(w.totalDeposits),
    totalWithdrawals: Number(w.totalWithdrawals),
    totalStakes: Number(w.totalStakes),
    totalWinnings: Number(w.totalWinnings),
    updatedAt: w.updatedAt.toISOString(),
  };
}

let authTablesVerified = false;
let ensureTablesInFlight: Promise<void> | null = null;

function getPgCode(err: unknown): string {
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return '';
}

function getPgMessage(err: unknown): string {
  let current: unknown = err;
  let lastMsg = '';
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const msg = (current as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) lastMsg = msg;
    current = (current as { cause?: unknown }).cause;
  }
  return lastMsg || (err instanceof Error ? err.message : 'unknown error');
}

function isTransientPgError(err: unknown): boolean {
  const code = getPgCode(err);
  if (
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '08000' ||
    code === '08003' ||
    code === '08006' ||
    code === '40P01' ||
    code === '40001' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED'
  ) {
    return true;
  }
  const msg = getPgMessage(err).toLowerCase();
  return (
    msg.includes('connection terminated') ||
    msg.includes('starting up') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('deadlock detected')
  );
}

async function withPgRetry<T>(operation: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientPgError(err)) {
        throw err;
      }
      const delayMs = attempt === 0 ? 350 : 900;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function toSafeJsonb<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value ?? {})) as T;
  } catch {
    return {} as T;
  }
}

const ALL_SCHEMA_TABLE_DDLS: ReadonlyArray<readonly [string, string]> = [
  [
    'users',
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      uid TEXT UNIQUE,
      account_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'USER',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      date_of_birth TEXT,
      age_verified BOOLEAN NOT NULL DEFAULT FALSE,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
      verification_code TEXT,
      phone_verification_code TEXT,
      reset_token_hash TEXT,
      reset_token_expires_at TEXT,
      kyc_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
      kyc_id_type TEXT,
      kyc_id_number_masked TEXT,
      daily_deposit_limit_ghs NUMERIC(14, 2) NOT NULL DEFAULT 5000.00,
      daily_loss_limit_ghs NUMERIC(14, 2) NOT NULL DEFAULT 2000.00,
      self_excluded_until TEXT,
      referred_by_sub_admin_id TEXT,
      referral_code_used TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'wallets',
    `CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'GHS',
      available_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      pending_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_deposits NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_withdrawals NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_stakes NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_winnings NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'transactions',
    `CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      balance_before_ghs NUMERIC(14, 2) NOT NULL,
      balance_after_ghs NUMERIC(14, 2) NOT NULL,
      description TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'leagues',
    `CREATE TABLE IF NOT EXISTS leagues (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      name TEXT NOT NULL,
      country TEXT NOT NULL,
      category TEXT NOT NULL,
      badge_code TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 100
    );`,
  ],
  [
    'teams',
    `CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      country TEXT NOT NULL,
      primary_color TEXT NOT NULL,
      secondary_color TEXT NOT NULL,
      rating NUMERIC(6, 2) NOT NULL DEFAULT 1500.00,
      avg_goals_scored NUMERIC(5, 2) NOT NULL DEFAULT 1.40,
      avg_goals_conceded NUMERIC(5, 2) NOT NULL DEFAULT 1.20,
      recent_form TEXT NOT NULL DEFAULT 'WDLWW'
    );`,
  ],
  [
    'standings',
    `CREATE TABLE IF NOT EXISTS standings (
      id SERIAL PRIMARY KEY,
      league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      played INTEGER NOT NULL DEFAULT 0,
      won INTEGER NOT NULL DEFAULT 0,
      drawn INTEGER NOT NULL DEFAULT 0,
      lost INTEGER NOT NULL DEFAULT 0,
      gf INTEGER NOT NULL DEFAULT 0,
      ga INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0
    );`,
  ],
  [
    'fixtures',
    `CREATE TABLE IF NOT EXISTS fixtures (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
      home_team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      away_team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      kickoff_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'UPCOMING',
      minute INTEGER NOT NULL DEFAULT 0,
      home_score INTEGER NOT NULL DEFAULT 0,
      away_score INTEGER NOT NULL DEFAULT 0,
      popular BOOLEAN NOT NULL DEFAULT FALSE,
      h2h_home_edge NUMERIC(5, 3) NOT NULL DEFAULT 0.000,
      venue TEXT NOT NULL DEFAULT '',
      events JSONB NOT NULL DEFAULT '[]'::jsonb,
      external_bookmaker_odds JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'markets',
    `CREATE TABLE IF NOT EXISTS markets (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      margin_percent NUMERIC(5, 2) NOT NULL DEFAULT 6.00,
      min_odds NUMERIC(6, 2) NOT NULL DEFAULT 1.05,
      max_odds NUMERIC(8, 2) NOT NULL DEFAULT 250.00
    );`,
  ],
  [
    'bets',
    `CREATE TABLE IF NOT EXISTS bets (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sub_admin_id TEXT,
      bet_type TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      stake_ghs NUMERIC(14, 2) NOT NULL,
      combined_odds NUMERIC(12, 4) NOT NULL,
      potential_win_ghs NUMERIC(14, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      settled_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'bet_selections',
    `CREATE TABLE IF NOT EXISTS bet_selections (
      id SERIAL PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      fixture_id TEXT NOT NULL,
      match_label TEXT NOT NULL,
      league_name TEXT NOT NULL,
      market_key TEXT NOT NULL,
      market_label TEXT NOT NULL,
      selection_key TEXT NOT NULL,
      selection_label TEXT NOT NULL,
      odds_taken NUMERIC(8, 2) NOT NULL,
      odds_source TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING'
    );`,
  ],
  [
    'bet_slips',
    `CREATE TABLE IF NOT EXISTS bet_slips (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      bet_type TEXT NOT NULL DEFAULT 'MULTIPLE',
      stake_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      combined_odds NUMERIC(12, 4) NOT NULL DEFAULT 1.0000,
      potential_win_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      selections JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'OPEN',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'booking_codes',
    `CREATE TABLE IF NOT EXISTS booking_codes (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      slip_id TEXT REFERENCES bet_slips(id) ON DELETE SET NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bet_type TEXT NOT NULL DEFAULT 'MULTIPLE',
      stake_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      combined_odds NUMERIC(12, 4) NOT NULL,
      potential_return_ghs NUMERIC(14, 2) NOT NULL,
      selections JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'BOOKED',
      linked_bet_id TEXT,
      expires_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'accepted_bets',
    `CREATE TABLE IF NOT EXISTS accepted_bets (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      booking_code TEXT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reference TEXT NOT NULL UNIQUE,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      bet_type TEXT NOT NULL,
      stake_ghs NUMERIC(14, 2) NOT NULL,
      combined_odds NUMERIC(12, 4) NOT NULL,
      potential_return_ghs NUMERIC(14, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'bet_history',
    `CREATE TABLE IF NOT EXISTS bet_history (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reference TEXT NOT NULL,
      booking_code TEXT,
      bet_type TEXT NOT NULL,
      mode TEXT NOT NULL,
      outcome TEXT NOT NULL,
      stake_ghs NUMERIC(14, 2) NOT NULL,
      combined_odds NUMERIC(12, 4) NOT NULL,
      final_return_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      selections_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
      settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'cashout_requests',
    `CREATE TABLE IF NOT EXISTS cashout_requests (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idempotency_key TEXT NOT NULL UNIQUE,
      requested_amount_ghs NUMERIC(14, 2),
      provider_quote_ghs NUMERIC(14, 2),
      status TEXT NOT NULL DEFAULT 'UNAVAILABLE',
      provider_note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'payment_providers',
    `CREATE TABLE IF NOT EXISTS payment_providers (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      supports_direct_init BOOLEAN NOT NULL DEFAULT TRUE,
      supports_webhook BOOLEAN NOT NULL DEFAULT TRUE,
      min_deposit_ghs NUMERIC(12, 2) NOT NULL DEFAULT 5.00,
      max_deposit_ghs NUMERIC(12, 2) NOT NULL DEFAULT 50000.00,
      min_withdraw_ghs NUMERIC(12, 2) NOT NULL DEFAULT 20.00,
      max_withdraw_ghs NUMERIC(12, 2) NOT NULL DEFAULT 25000.00,
      docs_url TEXT NOT NULL DEFAULT '',
      env_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
      notes TEXT NOT NULL DEFAULT ''
    );`,
  ],
  [
    'deposits',
    `CREATE TABLE IF NOT EXISTS deposits (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_code TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      amount_ghs NUMERIC(14, 2) NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING',
      provider_reference TEXT,
      checkout_url TEXT,
      status_message TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'withdrawals',
    `CREATE TABLE IF NOT EXISTS withdrawals (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_code TEXT NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      account_details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
      reviewed_by TEXT,
      review_note TEXT,
      reviewed_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'webhook_events',
    `CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reference TEXT,
      signature_valid BOOLEAN NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      processing_status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'sub_admins',
    `CREATE TABLE IF NOT EXISTS sub_admins (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      referral_code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
      platform_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 30.00,
      agent_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 70.00,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'commissions',
    `CREATE TABLE IF NOT EXISTS commissions (
      id TEXT PRIMARY KEY,
      sub_admin_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      bet_id TEXT NOT NULL,
      bet_reference TEXT NOT NULL,
      eligible_amount_ghs NUMERIC(14, 2) NOT NULL,
      platform_share_ghs NUMERIC(14, 2) NOT NULL,
      agent_share_ghs NUMERIC(14, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACCRUED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'notifications',
    `CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'promotions',
    `CREATE TABLE IF NOT EXISTS promotions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      description TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      min_stake_ghs NUMERIC(12, 2) NOT NULL DEFAULT 5.00,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      ends_at TEXT NOT NULL
    );`,
  ],
  [
    'support_tickets',
    `CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      admin_reply TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'login_history',
    `CREATE TABLE IF NOT EXISTS login_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      success BOOLEAN NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'audit_logs',
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'platform_state',
    `CREATE TABLE IF NOT EXISTS platform_state (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'bet_status_history',
    `CREATE TABLE IF NOT EXISTS bet_status_history (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL DEFAULT 'SYSTEM',
      reason TEXT NOT NULL DEFAULT '',
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'match_results',
    `CREATE TABLE IF NOT EXISTS match_results (
      fixture_id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score INTEGER NOT NULL DEFAULT 0,
      away_score INTEGER NOT NULL DEFAULT 0,
      halftime_home_score INTEGER,
      halftime_away_score INTEGER,
      match_status TEXT NOT NULL,
      status_detail TEXT,
      verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'market_settlements',
    `CREATE TABLE IF NOT EXISTS market_settlements (
      id TEXT PRIMARY KEY,
      fixture_id TEXT NOT NULL,
      market_key TEXT NOT NULL,
      selection_key TEXT NOT NULL,
      outcome TEXT NOT NULL,
      void_reason TEXT,
      result_score TEXT,
      settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'cashout_offers',
    `CREATE TABLE IF NOT EXISTS cashout_offers (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      offered_amount_pesewas INTEGER NOT NULL,
      offered_amount_ghs NUMERIC(14, 2) NOT NULL,
      max_quote_pesewas INTEGER NOT NULL,
      max_quote_ghs NUMERIC(14, 2) NOT NULL,
      pricing_margin_percent NUMERIC(5, 2) NOT NULL DEFAULT 6.00,
      pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'cashout_transactions',
    `CREATE TABLE IF NOT EXISTS cashout_transactions (
      id TEXT PRIMARY KEY,
      offer_id TEXT REFERENCES cashout_offers(id) ON DELETE SET NULL,
      bet_id TEXT NOT NULL UNIQUE REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idempotency_key TEXT NOT NULL UNIQUE,
      amount_pesewas INTEGER NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      max_quote_pesewas INTEGER NOT NULL,
      is_partial BOOLEAN NOT NULL DEFAULT FALSE,
      wallet_tx_id TEXT,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'wallet_transactions',
    `CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bet_id TEXT,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      tx_type TEXT NOT NULL,
      amount_pesewas INTEGER NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      balance_before_pesewas INTEGER NOT NULL,
      balance_after_pesewas INTEGER NOT NULL,
      description TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'bet_audit_logs',
    `CREATE TABLE IF NOT EXISTS bet_audit_logs (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL DEFAULT 'SYSTEM',
      actor_role TEXT NOT NULL DEFAULT 'SYSTEM',
      action TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      before_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      after_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'financial_security_alerts',
    `CREATE TABLE IF NOT EXISTS financial_security_alerts (
      id TEXT PRIMARY KEY,
      alert_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'HIGH',
      user_id TEXT,
      user_email TEXT,
      actor_user_id TEXT,
      actor_email TEXT,
      related_entity_id TEXT,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolved_by TEXT,
      resolved_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
  [
    'withdrawal_restrictions',
    `CREATE TABLE IF NOT EXISTS withdrawal_restrictions (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      user_email TEXT NOT NULL,
      user_account_id TEXT NOT NULL DEFAULT '',
      user_full_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      restriction_type TEXT NOT NULL DEFAULT 'MANUAL_REVIEW',
      reason TEXT NOT NULL DEFAULT '',
      disclaimer_message TEXT NOT NULL DEFAULT '',
      restricted_by_user_id TEXT,
      restricted_by_email TEXT,
      restricted_by_role TEXT,
      restricted_at TEXT,
      updated_by_user_id TEXT,
      updated_by_email TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      restored_by_user_id TEXT,
      restored_by_email TEXT,
      restored_by_role TEXT,
      restored_at TEXT,
      resolution_note TEXT
    );`,
  ],
  [
    'withdrawal_restriction_history',
    `CREATE TABLE IF NOT EXISTS withdrawal_restriction_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_email TEXT NOT NULL,
      user_account_id TEXT NOT NULL DEFAULT '',
      user_full_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      restriction_type TEXT NOT NULL DEFAULT 'MANUAL_REVIEW',
      reason TEXT NOT NULL DEFAULT '',
      disclaimer_message TEXT NOT NULL DEFAULT '',
      resolution_note TEXT,
      restricted_by_user_id TEXT,
      restricted_by_email TEXT,
      restricted_by_role TEXT,
      restricted_at TEXT,
      restored_by_user_id TEXT,
      restored_by_email TEXT,
      restored_by_role TEXT,
      restored_at TEXT,
      actor_user_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  ],
];

const IDEMPOTENT_BETTING_COLUMN_MIGRATIONS: Array<[string, string, string]> = [
  ['bets', 'booking_code', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS booking_code TEXT;`],
  ['bets', 'actual_payout_ghs', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS actual_payout_ghs NUMERIC(14, 2) DEFAULT 0.00;`],
  ['bets', 'profit_ghs', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS profit_ghs NUMERIC(14, 2) DEFAULT 0.00;`],
  ['bets', 'cashed_out_amount_ghs', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS cashed_out_amount_ghs NUMERIC(14, 2);`],
  ['bets', 'is_partial_cashout', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS is_partial_cashout BOOLEAN NOT NULL DEFAULT FALSE;`],
  ['bets', 'void_reason', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS void_reason TEXT;`],
  ['bets', 'settlement_error', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS settlement_error TEXT;`],
  ['bets', 'cashout_locked_at', `ALTER TABLE bets ADD COLUMN IF NOT EXISTS cashout_locked_at TIMESTAMPTZ;`],
  ['bet_selections', 'home_team', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS home_team TEXT;`],
  ['bet_selections', 'away_team', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS away_team TEXT;`],
  ['bet_selections', 'home_team_logo', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS home_team_logo TEXT;`],
  ['bet_selections', 'away_team_logo', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS away_team_logo TEXT;`],
  ['bet_selections', 'kickoff_at', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS kickoff_at TEXT;`],
  ['bet_selections', 'void_reason', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS void_reason TEXT;`],
  ['bet_selections', 'final_score', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS final_score TEXT;`],
  ['bet_selections', 'settled_at', `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS settled_at TEXT;`],
  ['bet_history', 'profit_ghs', `ALTER TABLE bet_history ADD COLUMN IF NOT EXISTS profit_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00;`],
  ['bet_history', 'void_reason', `ALTER TABLE bet_history ADD COLUMN IF NOT EXISTS void_reason TEXT;`],
  ['transactions', 'user_email', `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS user_email TEXT;`],
  ['transactions', 'status', `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'COMPLETED';`],
  ['transactions', 'direction', `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'CREDIT';`],
  ['transactions', 'related_bet_id', `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS related_bet_id TEXT;`],
  ['transactions', 'admin_id', `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS admin_id TEXT;`],
];

const IDEMPOTENT_BETTING_INDEXES: Array<[string, string]> = [
  ['idx_bets_user_status', `CREATE INDEX IF NOT EXISTS idx_bets_user_status ON bets (user_id, status);`],
  ['idx_bets_created_at', `CREATE INDEX IF NOT EXISTS idx_bets_created_at ON bets (created_at);`],
  ['idx_bets_status', `CREATE INDEX IF NOT EXISTS idx_bets_status ON bets (status);`],
  ['idx_bet_selections_bet_id', `CREATE INDEX IF NOT EXISTS idx_bet_selections_bet_id ON bet_selections (bet_id);`],
  ['idx_bet_selections_fixture_id', `CREATE INDEX IF NOT EXISTS idx_bet_selections_fixture_id ON bet_selections (fixture_id);`],
  ['idx_bet_history_user_outcome', `CREATE INDEX IF NOT EXISTS idx_bet_history_user_outcome ON bet_history (user_id, outcome);`],
  ['idx_bet_history_bet_id', `CREATE INDEX IF NOT EXISTS idx_bet_history_bet_id ON bet_history (bet_id);`],
  ['idx_bet_status_history_bet_id', `CREATE INDEX IF NOT EXISTS idx_bet_status_history_bet_id ON bet_status_history (bet_id);`],
  ['idx_bet_status_history_created_at', `CREATE INDEX IF NOT EXISTS idx_bet_status_history_created_at ON bet_status_history (created_at);`],
  ['idx_match_results_status', `CREATE INDEX IF NOT EXISTS idx_match_results_status ON match_results (match_status);`],
  ['uq_market_settlements_fixture_market_sel', `CREATE UNIQUE INDEX IF NOT EXISTS uq_market_settlements_fixture_market_sel ON market_settlements (fixture_id, market_key, selection_key);`],
  ['idx_market_settlements_fixture', `CREATE INDEX IF NOT EXISTS idx_market_settlements_fixture ON market_settlements (fixture_id);`],
  ['idx_cashout_offers_bet_id', `CREATE INDEX IF NOT EXISTS idx_cashout_offers_bet_id ON cashout_offers (bet_id);`],
  ['idx_cashout_offers_user_id', `CREATE INDEX IF NOT EXISTS idx_cashout_offers_user_id ON cashout_offers (user_id);`],
  ['idx_cashout_offers_expires_at', `CREATE INDEX IF NOT EXISTS idx_cashout_offers_expires_at ON cashout_offers (expires_at);`],
  ['idx_cashout_transactions_user_id', `CREATE INDEX IF NOT EXISTS idx_cashout_transactions_user_id ON cashout_transactions (user_id);`],
  ['idx_cashout_transactions_created_at', `CREATE INDEX IF NOT EXISTS idx_cashout_transactions_created_at ON cashout_transactions (created_at);`],
  ['idx_wallet_transactions_user_id', `CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_id ON wallet_transactions (user_id);`],
  ['idx_wallet_transactions_bet_id', `CREATE INDEX IF NOT EXISTS idx_wallet_transactions_bet_id ON wallet_transactions (bet_id);`],
  ['idx_wallet_transactions_created_at', `CREATE INDEX IF NOT EXISTS idx_wallet_transactions_created_at ON wallet_transactions (created_at);`],
  ['idx_bet_audit_logs_bet_id', `CREATE INDEX IF NOT EXISTS idx_bet_audit_logs_bet_id ON bet_audit_logs (bet_id);`],
  ['idx_bet_audit_logs_created_at', `CREATE INDEX IF NOT EXISTS idx_bet_audit_logs_created_at ON bet_audit_logs (created_at);`],
  ['idx_transactions_user_created', `CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions (user_id, created_at);`],
  ['idx_transactions_type', `CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions (type);`],
  ['idx_transactions_related_bet', `CREATE INDEX IF NOT EXISTS idx_transactions_related_bet ON transactions (related_bet_id);`],
  ['idx_fin_sec_alerts_status_created', `CREATE INDEX IF NOT EXISTS idx_fin_sec_alerts_status_created ON financial_security_alerts (status, created_at);`],
  ['idx_fin_sec_alerts_type', `CREATE INDEX IF NOT EXISTS idx_fin_sec_alerts_type ON financial_security_alerts (alert_type);`],
  ['idx_withdrawal_restrictions_status', `CREATE INDEX IF NOT EXISTS idx_withdrawal_restrictions_status ON withdrawal_restrictions (status);`],
  ['idx_withdrawal_restrictions_email', `CREATE INDEX IF NOT EXISTS idx_withdrawal_restrictions_email ON withdrawal_restrictions (user_email);`],
  ['idx_wr_history_user_created', `CREATE INDEX IF NOT EXISTS idx_wr_history_user_created ON withdrawal_restriction_history (user_id, created_at);`],
  ['idx_wr_history_created', `CREATE INDEX IF NOT EXISTS idx_wr_history_created ON withdrawal_restriction_history (created_at);`],
];

/**
 * Ensures all 34 relational tables, new columns, and indexes defined in
 * `src/db/schema.ts` exist in PostgreSQL without ever dropping or altering
 * existing data. Checks metadata first so non-owner app roles on Cloud SQL
 * never execute unnecessary DDL statements.
 */
export async function ensureAuthTablesExist(): Promise<void> {
  if (!isSqlConfigured() || authTablesVerified) return;
  if (ensureTablesInFlight) {
    return ensureTablesInFlight;
  }
  ensureTablesInFlight = (async () => {
    const pool = createPool();
    const [existingRes, colRes, idxRes] = await Promise.all([
      withPgRetry(() =>
        pool.query<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
        )
      ),
      withPgRetry(() =>
        pool.query<{ table_name: string; column_name: string }>(
          `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('bets', 'bet_selections', 'bet_history', 'transactions')`
        )
      ),
      withPgRetry(() =>
        pool.query<{ indexname: string }>(
          `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`
        )
      ),
    ]);

    const existingTables = new Set(existingRes.rows.map((r) => r.table_name));
    for (const [tableName, ddl] of ALL_SCHEMA_TABLE_DDLS) {
      if (!existingTables.has(tableName)) {
        try {
          await withPgRetry(() => pool.query(ddl));
          existingTables.add(tableName);
        } catch (err) {
          if (getPgCode(err) !== '42501') throw err;
        }
      }
    }

    if (
      !existingTables.has('withdrawal_restrictions') ||
      !existingTables.has('withdrawal_restriction_history')
    ) {
      usePlatformStateForWithdrawalRestrictions = true;
    }

    const existingCols = new Set(colRes.rows.map((r) => `${r.table_name}.${r.column_name}`));
    for (const [tableName, colName, stmt] of IDEMPOTENT_BETTING_COLUMN_MIGRATIONS) {
      if (!existingCols.has(`${tableName}.${colName}`)) {
        try {
          await withPgRetry(() => pool.query(stmt));
        } catch (err) {
          const code = getPgCode(err);
          if (code !== '42501' && code !== '42P01') throw err;
        }
      }
    }

    const existingIndexes = new Set(idxRes.rows.map((r) => r.indexname));
    for (const [idxName, stmt] of IDEMPOTENT_BETTING_INDEXES) {
      if (!existingIndexes.has(idxName)) {
        try {
          await withPgRetry(() => pool.query(stmt));
        } catch (err) {
          const code = getPgCode(err);
          if (code !== '42501' && code !== '42P01') throw err;
        }
      }
    }

    authTablesVerified = true;
  })().finally(() => {
    ensureTablesInFlight = null;
  });
  return ensureTablesInFlight;
}

export const ensureCoreTablesExist = ensureAuthTablesExist;

function mapSqlDepositRow(d: typeof deposits.$inferSelect): DepositRecord {
  return {
    id: d.id,
    reference: d.reference,
    idempotencyKey: d.idempotencyKey,
    userId: d.userId,
    providerCode: d.providerCode as DepositRecord['providerCode'],
    mode: d.mode as DepositRecord['mode'],
    amountGhs: Number(d.amountGhs),
    phone: d.phone,
    status: d.status as DepositRecord['status'],
    providerReference: d.providerReference,
    checkoutUrl: d.checkoutUrl,
    statusMessage: d.statusMessage,
    verifiedAt: d.verifiedAt,
    createdAt: d.createdAt.toISOString(),
  };
}

function mapSqlTxRow(tx: typeof transactions.$inferSelect): LedgerTransaction {
  return {
    id: tx.id,
    reference: tx.reference,
    idempotencyKey: tx.idempotencyKey,
    userId: tx.userId,
    userEmail: tx.userEmail ?? null,
    type: tx.type as LedgerTransaction['type'],
    status: (tx.status as LedgerTransaction['status']) ?? 'COMPLETED',
    direction: (tx.direction as LedgerTransaction['direction']) ?? undefined,
    relatedBetId: tx.relatedBetId ?? null,
    adminId: tx.adminId ?? null,
    debitAccount: tx.debitAccount,
    creditAccount: tx.creditAccount,
    amountGhs: Number(tx.amountGhs),
    balanceBeforeGhs: Number(tx.balanceBeforeGhs),
    balanceAfterGhs: Number(tx.balanceAfterGhs),
    description: tx.description,
    metadata: (tx.metadata ?? {}) as Record<string, unknown>,
    createdAt: tx.createdAt.toISOString(),
  };
}

function mapSqlWithdrawalRow(w: typeof withdrawals.$inferSelect): WithdrawalRecord {
  return {
    id: w.id,
    reference: w.reference,
    userId: w.userId,
    providerCode: w.providerCode as WithdrawalRecord['providerCode'],
    amountGhs: Number(w.amountGhs),
    accountDetails: w.accountDetails,
    status: w.status as WithdrawalRecord['status'],
    reviewedBy: w.reviewedBy,
    reviewNote: w.reviewNote,
    reviewedAt: w.reviewedAt,
    createdAt: w.createdAt.toISOString(),
  };
}

function mapSqlWebhookRow(wh: typeof webhookEvents.$inferSelect): WebhookEventRecord {
  return {
    id: wh.id,
    providerCode: wh.providerCode as WebhookEventRecord['providerCode'],
    eventType: wh.eventType,
    reference: wh.reference,
    signatureValid: wh.signatureValid,
    payload: (wh.payload ?? {}) as Record<string, unknown>,
    processingStatus: wh.processingStatus as WebhookEventRecord['processingStatus'],
    note: wh.note,
    createdAt: wh.createdAt.toISOString(),
  };
}

export async function upsertSqlDeposit(d: DepositRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db
      .insert(deposits)
      .values({
        id: d.id,
        reference: d.reference,
        idempotencyKey: d.idempotencyKey,
        userId: d.userId,
        providerCode: d.providerCode,
        mode: d.mode,
        amountGhs: String(d.amountGhs),
        phone: d.phone,
        status: d.status,
        providerReference: d.providerReference,
        checkoutUrl: d.checkoutUrl,
        statusMessage: d.statusMessage,
        verifiedAt: d.verifiedAt,
        createdAt: new Date(d.createdAt),
      })
      .onConflictDoUpdate({
        target: deposits.id,
        set: {
          status: d.status,
          providerReference: d.providerReference,
          checkoutUrl: d.checkoutUrl,
          statusMessage: d.statusMessage,
          verifiedAt: d.verifiedAt,
        },
      });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}

export async function findSqlDepositByRefOrId(idOrRef: string): Promise<DepositRecord | null> {
  if (!isSqlConfigured()) return null;
  const trimmed = idOrRef.trim();
  if (!trimmed) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(deposits)
      .where(
        or(
          eq(deposits.id, trimmed),
          eq(deposits.reference, trimmed),
          eq(deposits.providerReference, trimmed)
        )
      )
      .limit(1);
    return rows[0] ? mapSqlDepositRow(rows[0]) : null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function findSqlDepositByIdempotencyKey(key: string): Promise<DepositRecord | null> {
  if (!isSqlConfigured()) return null;
  const trimmed = key.trim();
  if (!trimmed) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(deposits)
      .where(eq(deposits.idempotencyKey, trimmed))
      .limit(1);
    return rows[0] ? mapSqlDepositRow(rows[0]) : null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function insertSqlWebhookEvent(wh: WebhookEventRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  const runInsert = async () => {
    const db = getDb();
    await db
      .insert(webhookEvents)
      .values({
        id: wh.id,
        providerCode: wh.providerCode,
        eventType: wh.eventType,
        reference: wh.reference,
        signatureValid: wh.signatureValid,
        payload: toSafeJsonb(wh.payload),
        processingStatus: wh.processingStatus,
        note: wh.note,
        createdAt: new Date(wh.createdAt),
      })
      .onConflictDoNothing({ target: webhookEvents.id });
  };
  try {
    await withPgRetry(runInsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runInsert);
      return;
    }
    throw err;
  }
}

export async function insertSqlAuditLog(entry: AuditLogRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  const runInsert = async () => {
    const db = getDb();
    await db
      .insert(auditLogs)
      .values({
        id: entry.id,
        actorUserId: entry.actorUserId,
        actorEmail: entry.actorEmail,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        details: entry.details,
        createdAt: new Date(entry.createdAt),
      })
      .onConflictDoNothing({ target: auditLogs.id });
  };
  try {
    await withPgRetry(runInsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runInsert);
      return;
    }
    throw err;
  }
}

export async function upsertSqlPlatformSettings(settings: PlatformSettings): Promise<void> {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db
      .insert(platformState)
      .values({
        key: 'settings',
        value: toSafeJsonb(settings),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformState.key,
        set: {
          value: toSafeJsonb(settings),
          updatedAt: new Date(),
        },
      });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}

export async function loadSqlPlatformSettings(): Promise<PlatformSettings | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(platformState)
      .where(eq(platformState.key, 'settings'))
      .limit(1);
    const val = rows[0]?.value;
    if (val && typeof val === 'object') {
      return val as PlatformSettings;
    }
    return null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function upsertSqlPublishedGames(payload: PublishedGamesPayload): Promise<void> {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db
      .insert(platformState)
      .values({
        key: 'published_games',
        value: toSafeJsonb(payload),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformState.key,
        set: {
          value: toSafeJsonb(payload),
          updatedAt: new Date(),
        },
      });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}

export async function loadSqlPublishedGames(): Promise<PublishedGamesPayload | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(platformState)
      .where(eq(platformState.key, 'published_games'))
      .limit(1);
    const val = rows[0]?.value as Partial<PublishedGamesPayload> | undefined;
    if (val && typeof val === 'object' && Array.isArray(val.fixtures)) {
      return {
        leagues: Array.isArray(val.leagues) ? val.leagues : [],
        teams: Array.isArray(val.teams) ? val.teams : [],
        fixtures: val.fixtures,
      };
    }
    return null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function loadSqlBookingCodes(): Promise<BookingCodeRecord[] | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(platformState)
      .where(eq(platformState.key, 'booking_codes'))
      .limit(1);
    const val = rows[0]?.value;
    if (Array.isArray(val)) {
      return val as BookingCodeRecord[];
    }
    return null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function upsertSqlBookingCodes(codes: BookingCodeRecord[]): Promise<void> {
  if (!isSqlConfigured()) return;
  const bounded = codes.slice(0, 500);
  const runUpsert = async () => {
    const db = getDb();
    await db
      .insert(platformState)
      .values({
        key: 'booking_codes',
        value: toSafeJsonb(bounded),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformState.key,
        set: {
          value: toSafeJsonb(bounded),
          updatedAt: new Date(),
        },
      });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}

export async function loadSqlWinCelebrationAcks(): Promise<Record<string, string>> {
  if (!isSqlConfigured()) return {};
  const runLookup = async () => {
    const db = getDb();
    const rows = await db
      .select()
      .from(platformState)
      .where(eq(platformState.key, 'win_celebration_acks'))
      .limit(1);
    const val = rows[0]?.value;
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val as Record<string, string>;
    }
    return {};
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return {};
    }
    throw err;
  }
}

export async function upsertSqlWinCelebrationAck(betId: string, ackAt: string): Promise<void> {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const existing = await loadSqlWinCelebrationAcks();
    const next: Record<string, string> = { ...existing, [betId]: ackAt };
    // Keep bounded to most recent 2,000 acknowledged bets
    const keys = Object.keys(next);
    if (keys.length > 2000) {
      keys
        .sort((a, b) => new Date(next[a]).getTime() - new Date(next[b]).getTime())
        .slice(0, keys.length - 2000)
        .forEach((k) => {
          delete next[k];
        });
    }
    const db = getDb();
    await db
      .insert(platformState)
      .values({
        key: 'win_celebration_acks',
        value: toSafeJsonb(next),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformState.key,
        set: {
          value: toSafeJsonb(next),
          updatedAt: new Date(),
        },
      });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}

export async function upsertSqlSettledBetAndPayout(
  bet: BetRecord,
  wallet: WalletRecord,
  tx?: LedgerTransaction | null,
  historyEntry?: BetHistoryRecord | null,
  cashoutRequest?: CashoutRequestRecord | null
): Promise<void> {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    const actualPayoutGhs =
      bet.actualPayoutGhs !== undefined
        ? Number(bet.actualPayoutGhs)
        : bet.status === 'WON'
          ? Number(bet.potentialWinGhs)
          : bet.status === 'CASHED_OUT'
            ? Number(bet.cashedOutAmountGhs ?? 0)
            : bet.status === 'VOID' || bet.status === 'CANCELLED'
              ? Number(bet.stakeGhs)
              : 0;
    const profitGhs =
      bet.profitGhs !== undefined
        ? Number(bet.profitGhs)
        : bet.status === 'PENDING'
          ? 0
          : Number((actualPayoutGhs - Number(bet.stakeGhs)).toFixed(2));

    await db
      .insert(bets)
      .values({
        id: bet.id,
        reference: bet.reference,
        bookingCode: bet.bookingCode ?? null,
        idempotencyKey: bet.idempotencyKey,
        userId: bet.userId,
        subAdminId: bet.subAdminId,
        betType: bet.betType,
        mode: bet.mode,
        stakeGhs: String(bet.stakeGhs),
        combinedOdds: String(bet.combinedOdds),
        potentialWinGhs: String(bet.potentialWinGhs),
        actualPayoutGhs: actualPayoutGhs.toFixed(2),
        profitGhs: profitGhs.toFixed(2),
        cashedOutAmountGhs:
          bet.cashedOutAmountGhs !== null && bet.cashedOutAmountGhs !== undefined
            ? Number(bet.cashedOutAmountGhs).toFixed(2)
            : null,
        isPartialCashout: Boolean(bet.isPartialCashout),
        voidReason: bet.voidReason ?? null,
        settlementError: bet.settlementError ?? null,
        status: bet.status,
        settledAt: bet.settledAt,
        createdAt: new Date(bet.createdAt),
      })
      .onConflictDoUpdate({
        target: bets.id,
        set: {
          bookingCode: bet.bookingCode ?? null,
          status: bet.status,
          settledAt: bet.settledAt,
          combinedOdds: String(bet.combinedOdds),
          potentialWinGhs: String(bet.potentialWinGhs),
          actualPayoutGhs: actualPayoutGhs.toFixed(2),
          profitGhs: profitGhs.toFixed(2),
          cashedOutAmountGhs:
            bet.cashedOutAmountGhs !== null && bet.cashedOutAmountGhs !== undefined
              ? Number(bet.cashedOutAmountGhs).toFixed(2)
              : null,
          isPartialCashout: Boolean(bet.isPartialCashout),
          voidReason: bet.voidReason ?? null,
          settlementError: bet.settlementError ?? null,
        },
      });

    if (bet.selections.length > 0) {
      await db.delete(betSelections).where(eq(betSelections.betId, bet.id));
      await db.insert(betSelections).values(
        bet.selections.map((sel) => ({
          betId: bet.id,
          fixtureId: sel.fixtureId,
          matchLabel: sel.matchLabel,
          homeTeam: sel.homeTeam ?? null,
          awayTeam: sel.awayTeam ?? null,
          homeTeamLogo: sel.homeTeamLogo ?? null,
          awayTeamLogo: sel.awayTeamLogo ?? null,
          leagueName: sel.leagueName,
          kickoffAt: sel.kickoffAt ?? null,
          marketKey: sel.marketKey,
          marketLabel: sel.marketLabel,
          selectionKey: sel.selectionKey,
          selectionLabel: sel.selectionLabel,
          oddsTaken: String(sel.oddsTaken),
          oddsSource: sel.oddsSource,
          status: sel.status,
          voidReason: sel.voidReason ?? null,
          finalScore: sel.finalScore ?? null,
          settledAt: sel.settledAt ?? null,
        }))
      );
    }

    await db
      .insert(wallets)
      .values({
        userId: wallet.userId,
        currency: wallet.currency,
        availableBalance: String(wallet.availableBalance),
        pendingBalance: String(wallet.pendingBalance),
        totalDeposits: String(wallet.totalDeposits),
        totalWithdrawals: String(wallet.totalWithdrawals),
        totalStakes: String(wallet.totalStakes),
        totalWinnings: String(wallet.totalWinnings),
        updatedAt: new Date(wallet.updatedAt),
      })
      .onConflictDoUpdate({
        target: wallets.userId,
        set: {
          availableBalance: String(wallet.availableBalance),
          pendingBalance: String(wallet.pendingBalance),
          totalDeposits: String(wallet.totalDeposits),
          totalWithdrawals: String(wallet.totalWithdrawals),
          totalStakes: String(wallet.totalStakes),
          totalWinnings: String(wallet.totalWinnings),
          updatedAt: new Date(wallet.updatedAt),
        },
      });

    if (tx) {
      await db
        .insert(transactions)
        .values({
          id: tx.id,
          reference: tx.reference,
          idempotencyKey: tx.idempotencyKey,
          userId: tx.userId,
          userEmail: tx.userEmail ?? null,
          type: tx.type,
          status: tx.status ?? 'COMPLETED',
          direction: tx.direction ?? (tx.type === 'BET_STAKE' ? 'DEBIT' : 'CREDIT'),
          relatedBetId: tx.relatedBetId ?? bet.id,
          adminId: tx.adminId ?? null,
          debitAccount: tx.debitAccount,
          creditAccount: tx.creditAccount,
          amountGhs: String(tx.amountGhs),
          balanceBeforeGhs: String(tx.balanceBeforeGhs),
          balanceAfterGhs: String(tx.balanceAfterGhs),
          description: tx.description,
          metadata: toSafeJsonb(tx.metadata),
          createdAt: new Date(tx.createdAt),
        })
        .onConflictDoNothing({ target: transactions.id });

      await db
        .insert(walletTransactions)
        .values({
          id: `wtx_${tx.id}`,
          userId: tx.userId,
          betId: bet.id,
          reference: tx.reference,
          idempotencyKey: tx.idempotencyKey,
          txType: tx.type,
          amountPesewas: Math.round(Number(tx.amountGhs) * 100),
          amountGhs: Number(tx.amountGhs).toFixed(2),
          balanceBeforePesewas: Math.round(Number(tx.balanceBeforeGhs) * 100),
          balanceAfterPesewas: Math.round(Number(tx.balanceAfterGhs) * 100),
          description: tx.description,
          metadata: toSafeJsonb(tx.metadata),
          createdAt: new Date(tx.createdAt),
        })
        .onConflictDoNothing({ target: walletTransactions.idempotencyKey });
    }

    if (historyEntry) {
      const hProfit =
        historyEntry.profitGhs !== undefined
          ? Number(historyEntry.profitGhs)
          : Number((Number(historyEntry.finalReturnGhs) - Number(historyEntry.stakeGhs)).toFixed(2));
      await db
        .insert(betHistory)
        .values({
          id: historyEntry.id,
          betId: historyEntry.betId,
          userId: historyEntry.userId,
          reference: historyEntry.reference,
          bookingCode: historyEntry.bookingCode,
          betType: historyEntry.betType,
          mode: historyEntry.mode,
          outcome: historyEntry.outcome,
          stakeGhs: String(historyEntry.stakeGhs),
          combinedOdds: String(historyEntry.combinedOdds),
          finalReturnGhs: String(historyEntry.finalReturnGhs),
          profitGhs: hProfit.toFixed(2),
          voidReason: historyEntry.voidReason ?? bet.voidReason ?? null,
          selectionsSnapshot: toSafeJsonb(historyEntry.selections),
          settledAt: new Date(historyEntry.settledAt),
        })
        .onConflictDoUpdate({
          target: betHistory.id,
          set: {
            outcome: historyEntry.outcome,
            combinedOdds: String(historyEntry.combinedOdds),
            finalReturnGhs: String(historyEntry.finalReturnGhs),
            profitGhs: hProfit.toFixed(2),
            voidReason: historyEntry.voidReason ?? bet.voidReason ?? null,
            selectionsSnapshot: toSafeJsonb(historyEntry.selections),
            settledAt: new Date(historyEntry.settledAt),
          },
        });
    }

    if (cashoutRequest) {
      await db
        .insert(cashoutRequests)
        .values({
          id: cashoutRequest.id,
          betId: cashoutRequest.betId,
          userId: cashoutRequest.userId,
          idempotencyKey: cashoutRequest.idempotencyKey,
          requestedAmountGhs:
            cashoutRequest.requestedAmountGhs !== null
              ? String(cashoutRequest.requestedAmountGhs)
              : null,
          providerQuoteGhs:
            cashoutRequest.providerQuoteGhs !== null
              ? String(cashoutRequest.providerQuoteGhs)
              : null,
          status: cashoutRequest.status,
          providerNote: cashoutRequest.providerNote,
          createdAt: new Date(cashoutRequest.createdAt),
        })
        .onConflictDoNothing({ target: cashoutRequests.id });
    }
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}

export interface AtomicDepositCreditInput {
  depositId: string;
  depositStatusMessage: string;
  verifiedAt: string;
  providerReference?: string | null;
  txId: string;
  txReference: string;
  idempotencyKey: string;
  userId: string;
  amountGhs: number;
  debitAccount: string;
  creditAccount: string;
  description: string;
  metadata: Record<string, unknown>;
}

export interface AtomicDepositCreditResult {
  duplicate: boolean;
  deposit: DepositRecord | null;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}

/**
 * Atomically marks a deposit VERIFIED, inserts the double-entry ledger transaction,
 * and credits the user's wallet inside a single PostgreSQL transaction with row-level
 * FOR UPDATE locking. Guarantees a deposit can NEVER be credited more than once, even
 * across concurrent Vercel serverless invocations.
 */
export async function creditSqlDepositAtomically(
  input: AtomicDepositCreditInput
): Promise<AtomicDepositCreditResult> {
  if (!isSqlConfigured()) {
    return { duplicate: false, deposit: null, wallet: null, tx: null };
  }

  const runAtomicCredit = async (): Promise<AtomicDepositCreditResult> => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const depRes = await client.query(
        'SELECT * FROM deposits WHERE id = $1 FOR UPDATE',
        [input.depositId]
      );
      const depRow = depRes.rows[0];
      if (!depRow) {
        await client.query('ROLLBACK');
        return { duplicate: false, deposit: null, wallet: null, tx: null };
      }

      const existingTxRes = await client.query(
        'SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1',
        [input.idempotencyKey]
      );
      if (depRow.status === 'VERIFIED' || existingTxRes.rows[0]) {
        if (depRow.status !== 'VERIFIED') {
          await client.query(
            'UPDATE deposits SET status = $1, status_message = $2, verified_at = COALESCE(verified_at, $3), provider_reference = COALESCE($4, provider_reference) WHERE id = $5',
            [
              'VERIFIED',
              input.depositStatusMessage,
              input.verifiedAt,
              input.providerReference ?? null,
              input.depositId,
            ]
          );
        }
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          depRow.user_id,
        ]);
        const finalDepRes = await client.query('SELECT * FROM deposits WHERE id = $1 LIMIT 1', [
          input.depositId,
        ]);
        await client.query('COMMIT');
        const dRow = finalDepRes.rows[0];
        const wRow = wRes.rows[0];
        const tRow = existingTxRes.rows[0];
        return {
          duplicate: true,
          deposit: dRow
            ? {
                id: dRow.id,
                reference: dRow.reference,
                idempotencyKey: dRow.idempotency_key,
                userId: dRow.user_id,
                providerCode: dRow.provider_code,
                mode: dRow.mode,
                amountGhs: Number(dRow.amount_ghs),
                phone: dRow.phone,
                status: dRow.status,
                providerReference: dRow.provider_reference,
                checkoutUrl: dRow.checkout_url,
                statusMessage: dRow.status_message,
                verifiedAt: dRow.verified_at,
                createdAt: new Date(dRow.created_at).toISOString(),
              }
            : null,
          wallet: wRow
            ? {
                userId: wRow.user_id,
                currency: 'GHS',
                availableBalance: Number(wRow.available_balance),
                pendingBalance: Number(wRow.pending_balance),
                totalDeposits: Number(wRow.total_deposits),
                totalWithdrawals: Number(wRow.total_withdrawals),
                totalStakes: Number(wRow.total_stakes),
                totalWinnings: Number(wRow.total_winnings),
                updatedAt: new Date(wRow.updated_at).toISOString(),
              }
            : null,
          tx: tRow
            ? {
                id: tRow.id,
                reference: tRow.reference,
                idempotencyKey: tRow.idempotency_key,
                userId: tRow.user_id,
                type: tRow.type,
                debitAccount: tRow.debit_account,
                creditAccount: tRow.credit_account,
                amountGhs: Number(tRow.amount_ghs),
                balanceBeforeGhs: Number(tRow.balance_before_ghs),
                balanceAfterGhs: Number(tRow.balance_after_ghs),
                description: tRow.description,
                metadata: (tRow.metadata ?? {}) as Record<string, unknown>,
                createdAt: new Date(tRow.created_at).toISOString(),
              }
            : null,
        };
      }

      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.userId]
      );
      const wRow = walletRes.rows[0];
      const amount = Math.round(input.amountGhs * 100) / 100;
      const before = Math.round(Number(wRow.available_balance) * 100) / 100;
      const after = Math.round((before + amount) * 100) / 100;
      const newTotalDeposits = Math.round((Number(wRow.total_deposits) + amount) * 100) / 100;
      const now = new Date();

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_deposits = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [after.toFixed(2), newTotalDeposits.toFixed(2), now, input.userId]
      );

      const userRes = await client.query<{ email: string }>(
        'SELECT email FROM users WHERE id = $1 LIMIT 1',
        [input.userId]
      );
      const userEmail = userRes.rows[0]?.email ?? null;

      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          debit_account, credit_account, amount_ghs,
          balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'COMPLETED','CREDIT',$7,$8,$9,$10,$11,$12,$13::jsonb,$14)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.userId,
          userEmail,
          'DEPOSIT',
          input.debitAccount,
          input.creditAccount,
          amount.toFixed(2),
          before.toFixed(2),
          after.toFixed(2),
          input.description,
          JSON.stringify(toSafeJsonb(input.metadata)),
          now,
        ]
      );

      const updatedDepRes = await client.query(
        `UPDATE deposits
         SET status = 'VERIFIED',
             status_message = $1,
             verified_at = $2,
             provider_reference = COALESCE($3, provider_reference)
         WHERE id = $4
         RETURNING *`,
        [input.depositStatusMessage, input.verifiedAt, input.providerReference ?? null, input.depositId]
      );

      await client.query('COMMIT');

      const dOut = updatedDepRes.rows[0];
      const wOut = updatedWalletRes.rows[0];
      const tOut = insertedTxRes.rows[0];

      return {
        duplicate: false,
        deposit: {
          id: dOut.id,
          reference: dOut.reference,
          idempotencyKey: dOut.idempotency_key,
          userId: dOut.user_id,
          providerCode: dOut.provider_code,
          mode: dOut.mode,
          amountGhs: Number(dOut.amount_ghs),
          phone: dOut.phone,
          status: dOut.status,
          providerReference: dOut.provider_reference,
          checkoutUrl: dOut.checkout_url,
          statusMessage: dOut.status_message,
          verifiedAt: dOut.verified_at,
          createdAt: new Date(dOut.created_at).toISOString(),
        },
        wallet: {
          userId: wOut.user_id,
          currency: 'GHS',
          availableBalance: Number(wOut.available_balance),
          pendingBalance: Number(wOut.pending_balance),
          totalDeposits: Number(wOut.total_deposits),
          totalWithdrawals: Number(wOut.total_withdrawals),
          totalStakes: Number(wOut.total_stakes),
          totalWinnings: Number(wOut.total_winnings),
          updatedAt: new Date(wOut.updated_at).toISOString(),
        },
        tx: {
          id: tOut.id,
          reference: tOut.reference,
          idempotencyKey: tOut.idempotency_key,
          userId: tOut.user_id,
          userEmail: tOut.user_email ?? userEmail,
          type: tOut.type,
          status: tOut.status ?? 'COMPLETED',
          direction: tOut.direction ?? 'CREDIT',
          relatedBetId: tOut.related_bet_id ?? null,
          adminId: tOut.admin_id ?? null,
          debitAccount: tOut.debit_account,
          creditAccount: tOut.credit_account,
          amountGhs: Number(tOut.amount_ghs),
          balanceBeforeGhs: Number(tOut.balance_before_ghs),
          balanceAfterGhs: Number(tOut.balance_after_ghs),
          description: tOut.description,
          metadata: (tOut.metadata ?? {}) as Record<string, unknown>,
          createdAt: new Date(tOut.created_at).toISOString(),
        },
      };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  };

  try {
    return await withPgRetry(runAtomicCredit);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return await withPgRetry(runAtomicCredit);
    }
    throw err;
  }
}

export interface AtomicManualCreditInput {
  txId: string;
  txReference: string;
  idempotencyKey: string;
  userId: string;
  amountGhs: number;
  debitAccount: string;
  creditAccount: string;
  description: string;
  metadata: Record<string, unknown>;
}

export interface AtomicManualCreditResult {
  duplicate: boolean;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}

/**
 * Atomically credits a user, sub-admin, or main admin wallet inside a single
 * PostgreSQL transaction with row-level FOR UPDATE locking and idempotency guard.
 */
export async function creditSqlWalletManuallyAtomically(
  input: AtomicManualCreditInput
): Promise<AtomicManualCreditResult> {
  if (!isSqlConfigured()) {
    return { duplicate: false, wallet: null, tx: null };
  }

  const runAtomicManualCredit = async (): Promise<AtomicManualCreditResult> => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingTxRes = await client.query(
        'SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1',
        [input.idempotencyKey]
      );
      if (existingTxRes.rows[0]) {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.userId,
        ]);
        await client.query('COMMIT');
        const wRow = wRes.rows[0];
        const tRow = existingTxRes.rows[0];
        return {
          duplicate: true,
          wallet: wRow
            ? {
                userId: wRow.user_id,
                currency: 'GHS',
                availableBalance: Number(wRow.available_balance),
                pendingBalance: Number(wRow.pending_balance),
                totalDeposits: Number(wRow.total_deposits),
                totalWithdrawals: Number(wRow.total_withdrawals),
                totalStakes: Number(wRow.total_stakes),
                totalWinnings: Number(wRow.total_winnings),
                updatedAt: new Date(wRow.updated_at).toISOString(),
              }
            : null,
          tx: {
            id: tRow.id,
            reference: tRow.reference,
            idempotencyKey: tRow.idempotency_key,
            userId: tRow.user_id,
            type: tRow.type,
            debitAccount: tRow.debit_account,
            creditAccount: tRow.credit_account,
            amountGhs: Number(tRow.amount_ghs),
            balanceBeforeGhs: Number(tRow.balance_before_ghs),
            balanceAfterGhs: Number(tRow.balance_after_ghs),
            description: tRow.description,
            metadata: (tRow.metadata ?? {}) as Record<string, unknown>,
            createdAt: new Date(tRow.created_at).toISOString(),
          },
        };
      }

      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.userId]
      );
      const wRow = walletRes.rows[0];
      const amount = Math.round(input.amountGhs * 100) / 100;
      const before = Math.round(Number(wRow.available_balance) * 100) / 100;
      const after = Math.round((before + amount) * 100) / 100;
      const now = new Date();

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             updated_at = $2
         WHERE user_id = $3
         RETURNING *`,
        [after.toFixed(2), now, input.userId]
      );

      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, type,
          debit_account, credit_account, amount_ghs,
          balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.userId,
          'ADMIN_ADJUSTMENT',
          input.debitAccount,
          input.creditAccount,
          amount.toFixed(2),
          before.toFixed(2),
          after.toFixed(2),
          input.description,
          JSON.stringify(toSafeJsonb(input.metadata)),
          now,
        ]
      );

      await client.query('COMMIT');

      const wOut = updatedWalletRes.rows[0];
      const tOut = insertedTxRes.rows[0];

      return {
        duplicate: false,
        wallet: {
          userId: wOut.user_id,
          currency: 'GHS',
          availableBalance: Number(wOut.available_balance),
          pendingBalance: Number(wOut.pending_balance),
          totalDeposits: Number(wOut.total_deposits),
          totalWithdrawals: Number(wOut.total_withdrawals),
          totalStakes: Number(wOut.total_stakes),
          totalWinnings: Number(wOut.total_winnings),
          updatedAt: new Date(wOut.updated_at).toISOString(),
        },
        tx: {
          id: tOut.id,
          reference: tOut.reference,
          idempotencyKey: tOut.idempotency_key,
          userId: tOut.user_id,
          type: tOut.type,
          debitAccount: tOut.debit_account,
          creditAccount: tOut.credit_account,
          amountGhs: Number(tOut.amount_ghs),
          balanceBeforeGhs: Number(tOut.balance_before_ghs),
          balanceAfterGhs: Number(tOut.balance_after_ghs),
          description: tOut.description,
          metadata: (tOut.metadata ?? {}) as Record<string, unknown>,
          createdAt: new Date(tOut.created_at).toISOString(),
        },
      };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  };

  try {
    return await withPgRetry(runAtomicManualCredit);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return await withPgRetry(runAtomicManualCredit);
    }
    throw err;
  }
}

export async function loadSqlWalletOverviewForUser(userId: string): Promise<{
  wallet: WalletRecord | null;
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  transactions: LedgerTransaction[];
} | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [walletRows, depRows, wdRows, txRows] = await Promise.all([
      db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
      db
        .select()
        .from(deposits)
        .where(eq(deposits.userId, userId))
        .orderBy(desc(deposits.createdAt))
        .limit(100),
      db
        .select()
        .from(withdrawals)
        .where(eq(withdrawals.userId, userId))
        .orderBy(desc(withdrawals.createdAt))
        .limit(100),
      db
        .select()
        .from(transactions)
        .where(eq(transactions.userId, userId))
        .orderBy(desc(transactions.createdAt))
        .limit(100),
    ]);
    return {
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null,
      deposits: depRows.map(mapSqlDepositRow),
      withdrawals: wdRows.map(mapSqlWithdrawalRow),
      transactions: txRows.map(mapSqlTxRow),
    };
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function loadFreshAdminDataFromSql(): Promise<{
  users: UserRecord[];
  wallets: WalletRecord[];
  deposits: DepositRecord[];
  withdrawals: WithdrawalRecord[];
  transactions: LedgerTransaction[];
  webhookEvents: WebhookEventRecord[];
  bets: AppStoreData['bets'];
  subAdmins: AppStoreData['subAdmins'];
  commissions: AppStoreData['commissions'];
  auditLogs: AppStoreData['auditLogs'];
  supportTickets: AppStoreData['supportTickets'];
  loginHistory: AppStoreData['loginHistory'];
  settings: PlatformSettings | null;
} | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [
      sqlUsers,
      sqlWallets,
      sqlDeposits,
      sqlWithdrawals,
      sqlTxs,
      sqlWebhooks,
      sqlBets,
      sqlBetSels,
      sqlSubAdmins,
      sqlCommissions,
      sqlAuditLogs,
      sqlTickets,
      sqlLoginHistory,
      sqlSettingsRows,
    ] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(wallets),
      db.select().from(deposits).orderBy(desc(deposits.createdAt)).limit(250),
      db.select().from(withdrawals).orderBy(desc(withdrawals.createdAt)).limit(250),
      db.select().from(transactions).orderBy(desc(transactions.createdAt)).limit(300),
      db.select().from(webhookEvents).orderBy(desc(webhookEvents.createdAt)).limit(150),
      db.select().from(bets).orderBy(desc(bets.createdAt)).limit(250),
      db.select().from(betSelections),
      db.select().from(subAdmins),
      db.select().from(commissions).orderBy(desc(commissions.createdAt)).limit(200),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200),
      db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(100),
      db.select().from(loginHistory).orderBy(desc(loginHistory.createdAt)).limit(150),
      db.select().from(platformState).where(eq(platformState.key, 'settings')).limit(1),
    ]);

    const activeSubAdminIds = new Set(
      sqlSubAdmins.filter((sa) => sa.status === 'ACTIVE').map((sa) => sa.userId)
    );

    return {
      users: sqlUsers.map((row) => {
        const mapped = mapSqlUserRow(row);
        if (mapped.role === 'USER' && activeSubAdminIds.has(mapped.id)) {
          mapped.role = 'SUB_ADMIN';
        }
        return mapped;
      }),
      wallets: sqlWallets.map(mapSqlWalletRow),
      deposits: sqlDeposits.map(mapSqlDepositRow),
      withdrawals: sqlWithdrawals.map(mapSqlWithdrawalRow),
      transactions: sqlTxs.map(mapSqlTxRow),
      webhookEvents: sqlWebhooks.map(mapSqlWebhookRow),
      bets: sqlBets.map((b) => ({
        id: b.id,
        reference: b.reference,
        idempotencyKey: b.idempotencyKey,
        userId: b.userId,
        subAdminId: b.subAdminId,
        betType: b.betType as AppStoreData['bets'][number]['betType'],
        mode: b.mode as AppStoreData['bets'][number]['mode'],
        stakeGhs: Number(b.stakeGhs),
        combinedOdds: Number(b.combinedOdds),
        potentialWinGhs: Number(b.potentialWinGhs),
        status: b.status as AppStoreData['bets'][number]['status'],
        settledAt: b.settledAt,
        createdAt: b.createdAt.toISOString(),
        selections: sqlBetSels
          .filter((s) => s.betId === b.id)
          .map((s) => ({
            fixtureId: s.fixtureId,
            matchLabel: s.matchLabel,
            leagueName: s.leagueName,
            marketKey: s.marketKey as AppStoreData['bets'][number]['selections'][number]['marketKey'],
            marketLabel: s.marketLabel,
            selectionKey: s.selectionKey,
            selectionLabel: s.selectionLabel,
            oddsTaken: Number(s.oddsTaken),
            oddsSource: s.oddsSource as AppStoreData['bets'][number]['selections'][number]['oddsSource'],
            status: s.status as AppStoreData['bets'][number]['selections'][number]['status'],
          })),
      })),
      subAdmins: sqlSubAdmins.map((sa) => ({
        userId: sa.userId,
        referralCode: sa.referralCode,
        status: sa.status as AppStoreData['subAdmins'][number]['status'],
        permissions: (sa.permissions ?? []) as string[],
        platformSharePercent: Number(sa.platformSharePercent),
        agentSharePercent: Number(sa.agentSharePercent),
        createdAt: sa.createdAt.toISOString(),
      })),
      commissions: sqlCommissions.map((c) => ({
        id: c.id,
        subAdminId: c.subAdminId,
        userId: c.userId,
        betId: c.betId,
        betReference: c.betReference,
        eligibleAmountGhs: Number(c.eligibleAmountGhs),
        platformShareGhs: Number(c.platformShareGhs),
        agentShareGhs: Number(c.agentShareGhs),
        status: c.status as AppStoreData['commissions'][number]['status'],
        createdAt: c.createdAt.toISOString(),
      })),
      auditLogs: sqlAuditLogs.map((al) => ({
        id: al.id,
        actorUserId: al.actorUserId,
        actorEmail: al.actorEmail,
        action: al.action,
        targetType: al.targetType,
        targetId: al.targetId,
        details: al.details,
        createdAt: al.createdAt.toISOString(),
      })),
      supportTickets: sqlTickets.map((tk) => ({
        id: tk.id,
        userId: tk.userId,
        subject: tk.subject,
        message: tk.message,
        status: tk.status as AppStoreData['supportTickets'][number]['status'],
        adminReply: tk.adminReply,
        createdAt: tk.createdAt.toISOString(),
        updatedAt: tk.updatedAt.toISOString(),
      })),
      loginHistory: sqlLoginHistory.map((lh) => ({
        id: lh.id,
        userId: lh.userId,
        ipAddress: lh.ipAddress,
        userAgent: lh.userAgent,
        success: lh.success,
        createdAt: lh.createdAt.toISOString(),
      })),
      settings:
        sqlSettingsRows[0]?.value && typeof sqlSettingsRows[0].value === 'object'
          ? (sqlSettingsRows[0].value as PlatformSettings)
          : null,
    };
  };
  await ensureAuthTablesExist();
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return await withPgRetry(runLookup);
    }
    throw err;
  }
}

/**
 * Fast, targeted upsert of a single user and their wallet directly into PostgreSQL.
 * Awaited during registration and admin setup so the account is immediately readable
 * from any other serverless container before the HTTP response is returned.
 */
export async function upsertSqlUserAndWallet(
  u: UserRecord,
  w?: WalletRecord | null
): Promise<void> {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    const normalizedEmail = u.email.trim().toLowerCase();
    await db
      .insert(users)
      .values({
        id: u.id,
        uid: null,
        accountId: u.accountId,
        email: normalizedEmail,
        passwordHash: u.passwordHash,
        role: u.role,
        status: u.status,
        fullName: u.fullName,
        phone: u.phone,
        dateOfBirth: u.dateOfBirth,
        ageVerified: u.ageVerified,
        emailVerified: u.emailVerified,
        phoneVerified: u.phoneVerified,
        verificationCode: u.verificationCode ?? null,
        phoneVerificationCode: u.phoneVerificationCode ?? null,
        resetTokenHash: u.resetTokenHash ?? null,
        resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
        kycStatus: u.kycStatus,
        kycIdType: u.kycIdType ?? null,
        kycIdNumberMasked: u.kycIdNumberMasked ?? null,
        dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
        dailyLossLimitGhs: String(u.dailyLossLimitGhs),
        selfExcludedUntil: u.selfExcludedUntil,
        referredBySubAdminId: u.referredBySubAdminId,
        referralCodeUsed: u.referralCodeUsed,
        createdAt: new Date(u.createdAt),
        updatedAt: new Date(u.updatedAt),
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: normalizedEmail,
          passwordHash: u.passwordHash,
          role: u.role,
          status: u.status,
          fullName: u.fullName,
          phone: u.phone,
          emailVerified: u.emailVerified,
          phoneVerified: u.phoneVerified,
          verificationCode: u.verificationCode ?? null,
          phoneVerificationCode: u.phoneVerificationCode ?? null,
          resetTokenHash: u.resetTokenHash ?? null,
          resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
          kycStatus: u.kycStatus,
          kycIdType: u.kycIdType ?? null,
          kycIdNumberMasked: u.kycIdNumberMasked ?? null,
          dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
          dailyLossLimitGhs: String(u.dailyLossLimitGhs),
          selfExcludedUntil: u.selfExcludedUntil,
          updatedAt: new Date(u.updatedAt),
        },
      });

    if (w) {
      // Never overwrite an existing atomic PostgreSQL wallet balance from user/login/profile upserts.
      // Only create the wallet row if it does not yet exist; all balance changes run through atomic SQL transactions.
      await db
        .insert(wallets)
        .values({
          userId: w.userId,
          currency: w.currency,
          availableBalance: String(w.availableBalance),
          pendingBalance: String(w.pendingBalance),
          totalDeposits: String(w.totalDeposits),
          totalWithdrawals: String(w.totalWithdrawals),
          totalStakes: String(w.totalStakes),
          totalWinnings: String(w.totalWinnings),
          updatedAt: new Date(w.updatedAt),
        })
        .onConflictDoNothing({ target: wallets.userId });
    }
  };

  try {
    await runUpsert();
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await runUpsert();
      return;
    }
    throw err;
  }
}

export async function upsertSqlSubAdmin(sa: SubAdminRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  const db = getDb();
  await db
    .insert(subAdmins)
    .values({
      userId: sa.userId,
      referralCode: sa.referralCode,
      status: sa.status,
      permissions: sa.permissions,
      platformSharePercent: String(sa.platformSharePercent),
      agentSharePercent: String(sa.agentSharePercent),
      createdAt: new Date(sa.createdAt),
    })
    .onConflictDoUpdate({
      target: subAdmins.userId,
      set: {
        status: sa.status,
        permissions: sa.permissions,
        platformSharePercent: String(sa.platformSharePercent),
        agentSharePercent: String(sa.agentSharePercent),
      },
    });
}

export async function upsertSqlCommission(c: CommissionRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  const db = getDb();
  await db
    .insert(commissions)
    .values({
      id: c.id,
      subAdminId: c.subAdminId,
      userId: c.userId,
      betId: c.betId,
      betReference: c.betReference,
      eligibleAmountGhs: String(c.eligibleAmountGhs),
      platformShareGhs: String(c.platformShareGhs),
      agentShareGhs: String(c.agentShareGhs),
      status: c.status,
      createdAt: new Date(c.createdAt),
    })
    .onConflictDoUpdate({
      target: commissions.id,
      set: {
        status: c.status,
      },
    });
}


function mapSqlSubAdminRow(sa: typeof subAdmins.$inferSelect): SubAdminRecord {
  return {
    userId: sa.userId,
    referralCode: sa.referralCode,
    status: sa.status as SubAdminRecord['status'],
    permissions: (sa.permissions ?? []) as string[],
    platformSharePercent: Number(sa.platformSharePercent),
    agentSharePercent: Number(sa.agentSharePercent),
    createdAt: sa.createdAt.toISOString(),
  };
}

export async function findSqlUserAndWalletById(
  userId: string
): Promise<{ user: UserRecord; wallet: WalletRecord | null; subAdmin: SubAdminRecord | null } | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [userRows, walletRows, subAdminRows] = await Promise.all([
      db.select().from(users).where(eq(users.id, userId)).limit(1),
      db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
      db.select().from(subAdmins).where(eq(subAdmins.userId, userId)).limit(1),
    ]);
    const userRow = userRows[0];
    if (!userRow) return null;
    const mappedUser = mapSqlUserRow(userRow);
    const mappedSubAdmin = subAdminRows[0] ? mapSqlSubAdminRow(subAdminRows[0]) : null;
    if (mappedSubAdmin && mappedSubAdmin.status === 'ACTIVE' && mappedUser.role === 'USER') {
      mappedUser.role = 'SUB_ADMIN';
    }
    return {
      user: mappedUser,
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null,
      subAdmin: mappedSubAdmin,
    };
  };
  try {
    return await runLookup();
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

export async function findSqlUserAndWalletByEmail(
  email: string
): Promise<{ user: UserRecord; wallet: WalletRecord | null; subAdmin: SubAdminRecord | null } | null> {
  if (!isSqlConfigured()) return null;
  const normalized = email.trim().toLowerCase();
  const runLookup = async () => {
    const db = getDb();
    const userRows = await db
      .select()
      .from(users)
      .where(sql`LOWER(TRIM(${users.email})) = ${normalized}`)
      .limit(1);
    const userRow = userRows[0];
    if (!userRow) return null;
    const [walletRows, subAdminRows] = await Promise.all([
      db.select().from(wallets).where(eq(wallets.userId, userRow.id)).limit(1),
      db.select().from(subAdmins).where(eq(subAdmins.userId, userRow.id)).limit(1),
    ]);
    const mappedUser = mapSqlUserRow(userRow);
    const mappedSubAdmin = subAdminRows[0] ? mapSqlSubAdminRow(subAdminRows[0]) : null;
    if (mappedSubAdmin && mappedSubAdmin.status === 'ACTIVE' && mappedUser.role === 'USER') {
      mappedUser.role = 'SUB_ADMIN';
    }
    return {
      user: mappedUser,
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null,
      subAdmin: mappedSubAdmin,
    };
  };
  try {
    return await runLookup();
  } catch (err) {
    if (getPgCode(err) === '42P01') {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}

/**
 * Atomic upsert of Firebase-authenticated user into PostgreSQL `users` table
 * (returns row). Sanitizes DB errors before throwing.
 */
export async function upsertFirebaseUserRecord(input: {
  id: string;
  uid: string;
  accountId: string;
  email: string;
  fullName: string;
  role: string;
  passwordHash: string;
}) {
  if (!isSqlConfigured()) return null;
  try {
    const db = getDb();
    const result = await db
      .insert(users)
      .values({
        id: input.id,
        uid: input.uid,
        accountId: input.accountId,
        email: input.email,
        fullName: input.fullName,
        role: input.role,
        passwordHash: input.passwordHash,
        ageVerified: true,
        emailVerified: true,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: input.email,
          fullName: input.fullName,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function findSqlUserByUid(uid: string) {
  if (!isSqlConfigured()) return null;
  try {
    const db = getDb();
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

/**
 * Persists the authoritative STRIKEBET store snapshot into Cloud SQL PostgreSQL
 * across relational tables using Drizzle type-safe upserts.
 */
export async function syncStoreSnapshotToSql(store: AppStoreData): Promise<void> {
  if (!isSqlConfigured()) return;
  await ensureAuthTablesExist();
  const db = getDb();
  const safeSettings = toSafeJsonb(store.settings);
  const runPlatformStateUpsert = async () => {
    const now = new Date();
    await db
      .insert(platformState)
      .values({
        key: 'settings',
        value: safeSettings,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: platformState.key,
        set: { value: safeSettings, updatedAt: now },
      });
  };
  try {
    try {
      await withPgRetry(runPlatformStateUpsert);
    } catch (err) {
      if (getPgCode(err) === '42P01') {
        authTablesVerified = false;
        await ensureAuthTablesExist();
        await withPgRetry(runPlatformStateUpsert);
      } else {
        throw err;
      }
    }

    for (const l of store.leagues) {
      await db
        .insert(leagues)
        .values({
          id: l.id,
          externalId: l.externalId ?? null,
          provider: l.provider,
          name: l.name,
          country: l.country,
          category: l.category,
          badgeCode: l.badgeCode,
          accentColor: l.accentColor,
          priority: l.priority,
        })
        .onConflictDoUpdate({
          target: leagues.id,
          set: { name: l.name, provider: l.provider, priority: l.priority },
        });
    }

    for (const t of store.teams) {
      await db
        .insert(teams)
        .values({
          id: t.id,
          externalId: t.externalId ?? null,
          provider: t.provider,
          name: t.name,
          shortName: t.shortName,
          country: t.country,
          primaryColor: t.primaryColor,
          secondaryColor: t.secondaryColor,
          rating: String(t.rating),
          avgGoalsScored: String(t.avgGoalsScored),
          avgGoalsConceded: String(t.avgGoalsConceded),
          recentForm: t.recentForm,
        })
        .onConflictDoUpdate({
          target: teams.id,
          set: {
            rating: String(t.rating),
            avgGoalsScored: String(t.avgGoalsScored),
            avgGoalsConceded: String(t.avgGoalsConceded),
            recentForm: t.recentForm,
          },
        });
    }

    for (const f of store.fixtures) {
      await db
        .insert(fixtures)
        .values({
          id: f.id,
          externalId: f.externalId ?? null,
          provider: f.provider,
          leagueId: f.leagueId,
          homeTeamId: f.homeTeamId,
          awayTeamId: f.awayTeamId,
          category: f.category,
          kickoffAt: f.kickoffAt,
          status: f.status,
          minute: f.minute,
          homeScore: f.homeScore,
          awayScore: f.awayScore,
          popular: f.popular,
          h2hHomeEdge: String(f.h2hHomeEdge),
          venue: f.venue,
          events: f.events,
          externalBookmakerOdds: f.externalBookmakerOdds ?? null,
          updatedAt: new Date(f.updatedAt),
        })
        .onConflictDoUpdate({
          target: fixtures.id,
          set: {
            status: f.status,
            minute: f.minute,
            homeScore: f.homeScore,
            awayScore: f.awayScore,
            events: f.events,
            updatedAt: new Date(),
          },
        });
    }

    for (const m of store.markets) {
      await db
        .insert(markets)
        .values({
          key: m.key,
          label: m.label,
          enabled: m.enabled,
          marginPercent: String(m.marginPercent),
          minOdds: String(m.minOdds),
          maxOdds: String(m.maxOdds),
        })
        .onConflictDoUpdate({
          target: markets.key,
          set: {
            enabled: m.enabled,
            marginPercent: String(m.marginPercent),
            minOdds: String(m.minOdds),
            maxOdds: String(m.maxOdds),
          },
        });
    }

    for (const p of store.paymentProviders) {
      await db
        .insert(paymentProviders)
        .values({
          code: p.code,
          name: p.name,
          category: p.category,
          enabled: p.enabled,
          mode: p.mode,
          supportsDirectInit: p.supportsDirectInit,
          supportsWebhook: p.supportsWebhook,
          minDepositGhs: String(p.minDepositGhs),
          maxDepositGhs: String(p.maxDepositGhs),
          minWithdrawGhs: String(p.minWithdrawGhs),
          maxWithdrawGhs: String(p.maxWithdrawGhs),
          docsUrl: p.docsUrl,
          envKeys: p.envKeys,
          notes: p.notes,
        })
        .onConflictDoUpdate({
          target: paymentProviders.code,
          set: {
            enabled: p.enabled,
            mode: p.mode,
            minDepositGhs: String(p.minDepositGhs),
            maxDepositGhs: String(p.maxDepositGhs),
          },
        });
    }

    for (const pr of store.promotions) {
      await db
        .insert(promotions)
        .values({
          id: pr.id,
          title: pr.title,
          subtitle: pr.subtitle,
          description: pr.description,
          code: pr.code,
          category: pr.category,
          minStakeGhs: String(pr.minStakeGhs),
          active: pr.active,
          endsAt: pr.endsAt,
        })
        .onConflictDoNothing({ target: promotions.id });
    }

    for (const u of store.users) {
      // Never overwrite existing PostgreSQL user rows (especially role, status, or passwordHash)
      // from a stale background snapshot on another serverless container. All intentional user
      // mutations (registration, profile edits, KYC, role promotion/demotion) write directly via
      // upsertSqlUserAndWallet().
      const normalizedEmail = u.email.trim().toLowerCase();
      await db
        .insert(users)
        .values({
          id: u.id,
          uid: null,
          accountId: u.accountId,
          email: normalizedEmail,
          passwordHash: u.passwordHash,
          role: u.role,
          status: u.status,
          fullName: u.fullName,
          phone: u.phone,
          dateOfBirth: u.dateOfBirth,
          ageVerified: u.ageVerified,
          emailVerified: u.emailVerified,
          phoneVerified: u.phoneVerified,
          verificationCode: u.verificationCode ?? null,
          phoneVerificationCode: u.phoneVerificationCode ?? null,
          resetTokenHash: u.resetTokenHash ?? null,
          resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
          kycStatus: u.kycStatus,
          kycIdType: u.kycIdType ?? null,
          kycIdNumberMasked: u.kycIdNumberMasked ?? null,
          dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
          dailyLossLimitGhs: String(u.dailyLossLimitGhs),
          selfExcludedUntil: u.selfExcludedUntil,
          referredBySubAdminId: u.referredBySubAdminId,
          referralCodeUsed: u.referralCodeUsed,
          createdAt: new Date(u.createdAt),
          updatedAt: new Date(u.updatedAt),
        })
        .onConflictDoNothing({ target: users.id });
    }

    for (const w of store.wallets) {
      // Never overwrite existing atomic PostgreSQL wallet balances from a stale background snapshot.
      // Only create missing wallet rows; all wallet mutations go through atomic SQL transactions.
      await db
        .insert(wallets)
        .values({
          userId: w.userId,
          currency: w.currency,
          availableBalance: String(w.availableBalance),
          pendingBalance: String(w.pendingBalance),
          totalDeposits: String(w.totalDeposits),
          totalWithdrawals: String(w.totalWithdrawals),
          totalStakes: String(w.totalStakes),
          totalWinnings: String(w.totalWinnings),
          updatedAt: new Date(w.updatedAt),
        })
        .onConflictDoNothing({ target: wallets.userId });
    }

    for (const tx of store.transactions.slice(0, 100)) {
      await db
        .insert(transactions)
        .values({
          id: tx.id,
          reference: tx.reference,
          idempotencyKey: tx.idempotencyKey,
          userId: tx.userId,
          userEmail: tx.userEmail ?? null,
          type: tx.type,
          status: tx.status ?? 'COMPLETED',
          direction: tx.direction ?? (tx.type === 'BET_STAKE' || tx.type === 'WITHDRAWAL_HOLD' ? 'DEBIT' : 'CREDIT'),
          relatedBetId: tx.relatedBetId ?? null,
          adminId: tx.adminId ?? null,
          debitAccount: tx.debitAccount,
          creditAccount: tx.creditAccount,
          amountGhs: String(tx.amountGhs),
          balanceBeforeGhs: String(tx.balanceBeforeGhs),
          balanceAfterGhs: String(tx.balanceAfterGhs),
          description: tx.description,
          metadata: tx.metadata,
          createdAt: new Date(tx.createdAt),
        })
        .onConflictDoNothing({ target: transactions.id });
    }

    for (const b of store.bets.slice(0, 100)) {
      const inserted = await db
        .insert(bets)
        .values({
          id: b.id,
          reference: b.reference,
          idempotencyKey: b.idempotencyKey,
          userId: b.userId,
          subAdminId: b.subAdminId,
          betType: b.betType,
          mode: b.mode,
          stakeGhs: String(b.stakeGhs),
          combinedOdds: String(b.combinedOdds),
          potentialWinGhs: String(b.potentialWinGhs),
          status: b.status,
          settledAt: b.settledAt,
          createdAt: new Date(b.createdAt),
        })
        .onConflictDoUpdate({
          target: bets.id,
          set: { status: b.status, settledAt: b.settledAt },
        })
        .returning({ id: bets.id });

      if (inserted[0]) {
        const existingSels = await db
          .select({ id: betSelections.id })
          .from(betSelections)
          .where(eq(betSelections.betId, b.id))
          .limit(1);
        if (existingSels.length === 0) {
          for (const s of b.selections) {
            await db.insert(betSelections).values({
              betId: b.id,
              fixtureId: s.fixtureId,
              matchLabel: s.matchLabel,
              leagueName: s.leagueName,
              marketKey: s.marketKey,
              marketLabel: s.marketLabel,
              selectionKey: s.selectionKey,
              selectionLabel: s.selectionLabel,
              oddsTaken: String(s.oddsTaken),
              oddsSource: s.oddsSource,
              status: s.status,
            });
          }
        }
      }
    }

    for (const d of store.deposits.slice(0, 100)) {
      await db
        .insert(deposits)
        .values({
          id: d.id,
          reference: d.reference,
          idempotencyKey: d.idempotencyKey,
          userId: d.userId,
          providerCode: d.providerCode,
          mode: d.mode,
          amountGhs: String(d.amountGhs),
          phone: d.phone,
          status: d.status,
          providerReference: d.providerReference,
          checkoutUrl: d.checkoutUrl,
          statusMessage: d.statusMessage,
          verifiedAt: d.verifiedAt,
          createdAt: new Date(d.createdAt),
        })
        .onConflictDoUpdate({
          target: deposits.id,
          set: { status: d.status, statusMessage: d.statusMessage, verifiedAt: d.verifiedAt },
        });
    }

    for (const wd of store.withdrawals.slice(0, 100)) {
      await db
        .insert(withdrawals)
        .values({
          id: wd.id,
          reference: wd.reference,
          userId: wd.userId,
          providerCode: wd.providerCode,
          amountGhs: String(wd.amountGhs),
          accountDetails: wd.accountDetails,
          status: wd.status,
          reviewedBy: wd.reviewedBy,
          reviewNote: wd.reviewNote,
          reviewedAt: wd.reviewedAt,
          createdAt: new Date(wd.createdAt),
        })
        .onConflictDoUpdate({
          target: withdrawals.id,
          set: { status: wd.status, reviewedBy: wd.reviewedBy, reviewNote: wd.reviewNote, reviewedAt: wd.reviewedAt },
        });
    }

    for (const wh of store.webhookEvents.slice(0, 50)) {
      await db
        .insert(webhookEvents)
        .values({
          id: wh.id,
          providerCode: wh.providerCode,
          eventType: wh.eventType,
          reference: wh.reference,
          signatureValid: wh.signatureValid,
          payload: wh.payload,
          processingStatus: wh.processingStatus,
          note: wh.note,
          createdAt: new Date(wh.createdAt),
        })
        .onConflictDoNothing({ target: webhookEvents.id });
    }

    for (const sa of store.subAdmins) {
      // Never overwrite existing PostgreSQL sub_admins rows from a stale background snapshot.
      // All sub-admin promotions, permission edits, and status updates write via upsertSqlSubAdmin().
      await db
        .insert(subAdmins)
        .values({
          userId: sa.userId,
          referralCode: sa.referralCode,
          status: sa.status,
          permissions: sa.permissions,
          platformSharePercent: String(sa.platformSharePercent),
          agentSharePercent: String(sa.agentSharePercent),
          createdAt: new Date(sa.createdAt),
        })
        .onConflictDoNothing({ target: subAdmins.userId });
    }

    for (const c of store.commissions.slice(0, 100)) {
      await db
        .insert(commissions)
        .values({
          id: c.id,
          subAdminId: c.subAdminId,
          userId: c.userId,
          betId: c.betId,
          betReference: c.betReference,
          eligibleAmountGhs: String(c.eligibleAmountGhs),
          platformShareGhs: String(c.platformShareGhs),
          agentShareGhs: String(c.agentShareGhs),
          status: c.status,
          createdAt: new Date(c.createdAt),
        })
        .onConflictDoUpdate({
          target: commissions.id,
          set: { status: c.status },
        });
    }

    for (const n of store.notifications.slice(0, 50)) {
      await db
        .insert(notifications)
        .values({
          id: n.id,
          userId: n.userId,
          category: n.category,
          title: n.title,
          message: n.message,
          readBy: n.readBy,
          createdAt: new Date(n.createdAt),
        })
        .onConflictDoUpdate({
          target: notifications.id,
          set: { readBy: n.readBy },
        });
    }

    for (const tk of store.supportTickets.slice(0, 50)) {
      await db
        .insert(supportTickets)
        .values({
          id: tk.id,
          userId: tk.userId,
          subject: tk.subject,
          message: tk.message,
          status: tk.status,
          adminReply: tk.adminReply,
          createdAt: new Date(tk.createdAt),
          updatedAt: new Date(tk.updatedAt),
        })
        .onConflictDoUpdate({
          target: supportTickets.id,
          set: { status: tk.status, adminReply: tk.adminReply, updatedAt: new Date(tk.updatedAt) },
        });
    }

    for (const lh of store.loginHistory.slice(0, 50)) {
      await db
        .insert(loginHistory)
        .values({
          id: lh.id,
          userId: lh.userId,
          ipAddress: lh.ipAddress,
          userAgent: lh.userAgent,
          success: lh.success,
          createdAt: new Date(lh.createdAt),
        })
        .onConflictDoNothing({ target: loginHistory.id });
    }

    for (const al of store.auditLogs.slice(0, 50)) {
      await db
        .insert(auditLogs)
        .values({
          id: al.id,
          actorUserId: al.actorUserId,
          actorEmail: al.actorEmail,
          action: al.action,
          targetType: al.targetType,
          targetId: al.targetId,
          details: al.details,
          createdAt: new Date(al.createdAt),
        })
        .onConflictDoNothing({ target: auditLogs.id });
    }

    // Seed standings once if table is empty
    const existingStandings = await db.select({ id: standings.id }).from(standings).limit(1);
    if (existingStandings.length === 0) {
      for (const s of store.standings) {
        await db.insert(standings).values({
          leagueId: s.leagueId,
          teamId: s.teamId,
          position: s.position,
          played: s.played,
          won: s.won,
          drawn: s.drawn,
          lost: s.lost,
          gf: s.gf,
          ga: s.ga,
          points: s.points,
        });
      }
    }
  } catch (error) {
    const pgCode = getPgCode(error);
    const pgMsg = getPgMessage(error);
    if (pgCode === '42P01') {
      console.warn(`[db] Snapshot sync skipped for unmigrated table (${pgCode}): ${pgMsg}`);
      return;
    }
    console.error(`[db] Cloud SQL sync failed (code=${pgCode || 'NONE'}): ${pgMsg}`);
    throw new Error('Database synchronization failed. Please try again later.', { cause: error });
  }
}

/**
 * Hydrates the live runtime store from Cloud SQL PostgreSQL on incoming requests
 * when SQL contains persisted records. Uses lazy pool access only.
 */
export async function loadStoreSnapshotFromSql(seedFallback: AppStoreData): Promise<AppStoreData> {
  if (!isSqlConfigured()) return seedFallback;
  const db = getDb();
  const runLoad = async (): Promise<AppStoreData> => {
    await ensureAuthTablesExist();
    const sqlUsers = await withPgRetry(() => db.select().from(users));
    if (sqlUsers.length === 0) {
      try {
        await syncStoreSnapshotToSql(seedFallback);
      } catch (seedErr) {
        console.warn(
          `[db] Initial seed sync deferred (code=${getPgCode(seedErr) || 'NONE'}): ${getPgMessage(seedErr)}`
        );
      }
      return seedFallback;
    }

    const [
      sqlWallets,
      sqlTxs,
      sqlLeagues,
      sqlTeams,
      sqlStandings,
      sqlFixtures,
      sqlMarkets,
      sqlBets,
      sqlBetSels,
      sqlBetHistory,
      sqlCashoutReqs,
      sqlProviders,
      sqlDeposits,
      sqlWithdrawals,
      sqlWebhooks,
      sqlSubAdmins,
      sqlCommissions,
      sqlNotifications,
      sqlPromos,
      sqlTickets,
      sqlLoginHistory,
      sqlAuditLogs,
      sqlState,
      sqlWithdrawalRestrictions,
      sqlWithdrawalRestrictionHistory,
    ] = await Promise.all([
      db.select().from(wallets),
      db.select().from(transactions),
      db.select().from(leagues),
      db.select().from(teams),
      db.select().from(standings),
      db.select().from(fixtures),
      db.select().from(markets),
      db.select().from(bets),
      db.select().from(betSelections),
      db.select().from(betHistory),
      db.select().from(cashoutRequests),
      db.select().from(paymentProviders),
      db.select().from(deposits),
      db.select().from(withdrawals),
      db.select().from(webhookEvents),
      db.select().from(subAdmins),
      db.select().from(commissions),
      db.select().from(notifications),
      db.select().from(promotions),
      db.select().from(supportTickets),
      db.select().from(loginHistory),
      db.select().from(auditLogs),
      db.select().from(platformState).where(eq(platformState.key, 'settings')).limit(1),
      loadAllSqlWithdrawalRestrictions().catch(() => [] as WithdrawalRestrictionRecord[]),
      loadSqlWithdrawalRestrictionHistory(500).catch(() => [] as WithdrawalRestrictionHistoryRecord[]),
    ]);

    const cashoutByBetId = new Map<string, { amount: number; quote: number | null }>();
    for (const cr of sqlCashoutReqs) {
      if (cr.status === 'COMPLETED' && cr.requestedAmountGhs !== null) {
        cashoutByBetId.set(cr.betId, {
          amount: Number(cr.requestedAmountGhs),
          quote: cr.providerQuoteGhs !== null ? Number(cr.providerQuoteGhs) : null,
        });
      }
    }
    const historyByBetId = new Map<string, number>();
    for (const bh of sqlBetHistory) {
      if (bh.outcome === 'CASHED_OUT') {
        historyByBetId.set(bh.betId, Number(bh.finalReturnGhs));
      }
    }

    const activeSubAdminIds = new Set(
      sqlSubAdmins.filter((sa) => sa.status === 'ACTIVE').map((sa) => sa.userId)
    );

    return {
      users: sqlUsers.map((u) => ({
        id: u.id,
        accountId: u.accountId,
        email: u.email,
        passwordHash: u.passwordHash,
        role: (u.role === 'USER' && activeSubAdminIds.has(u.id)
          ? 'SUB_ADMIN'
          : u.role) as AppStoreData['users'][number]['role'],
        status: u.status as AppStoreData['users'][number]['status'],
        fullName: u.fullName,
        phone: u.phone,
        dateOfBirth: u.dateOfBirth,
        ageVerified: u.ageVerified,
        emailVerified: u.emailVerified,
        phoneVerified: u.phoneVerified,
        verificationCode: u.verificationCode,
        phoneVerificationCode: u.phoneVerificationCode,
        resetTokenHash: u.resetTokenHash,
        resetTokenExpiresAt: u.resetTokenExpiresAt,
        kycStatus: u.kycStatus as AppStoreData['users'][number]['kycStatus'],
        kycIdType: u.kycIdType,
        kycIdNumberMasked: u.kycIdNumberMasked,
        dailyDepositLimitGhs: Number(u.dailyDepositLimitGhs),
        dailyLossLimitGhs: Number(u.dailyLossLimitGhs),
        selfExcludedUntil: u.selfExcludedUntil,
        referredBySubAdminId: u.referredBySubAdminId,
        referralCodeUsed: u.referralCodeUsed,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      })),
      wallets: sqlWallets.map((w) => ({
        userId: w.userId,
        currency: 'GHS' as const,
        availableBalance: Number(w.availableBalance),
        pendingBalance: Number(w.pendingBalance),
        totalDeposits: Number(w.totalDeposits),
        totalWithdrawals: Number(w.totalWithdrawals),
        totalStakes: Number(w.totalStakes),
        totalWinnings: Number(w.totalWinnings),
        updatedAt: w.updatedAt.toISOString(),
      })),
      transactions: sqlTxs
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((tx) => ({
          id: tx.id,
          reference: tx.reference,
          idempotencyKey: tx.idempotencyKey,
          userId: tx.userId,
          type: tx.type as AppStoreData['transactions'][number]['type'],
          debitAccount: tx.debitAccount,
          creditAccount: tx.creditAccount,
          amountGhs: Number(tx.amountGhs),
          balanceBeforeGhs: Number(tx.balanceBeforeGhs),
          balanceAfterGhs: Number(tx.balanceAfterGhs),
          description: tx.description,
          metadata: (tx.metadata ?? {}) as Record<string, unknown>,
          createdAt: tx.createdAt.toISOString(),
        })),
      leagues:
        sqlLeagues.length > 0
          ? sqlLeagues.map((l) => ({
              id: l.id,
              externalId: l.externalId ?? undefined,
              provider: l.provider as AppStoreData['leagues'][number]['provider'],
              name: l.name,
              country: l.country,
              category: l.category as AppStoreData['leagues'][number]['category'],
              badgeCode: l.badgeCode,
              accentColor: l.accentColor,
              priority: l.priority,
            }))
          : seedFallback.leagues,
      teams:
        sqlTeams.length > 0
          ? sqlTeams.map((t) => ({
              id: t.id,
              externalId: t.externalId ?? undefined,
              provider: t.provider as AppStoreData['teams'][number]['provider'],
              name: t.name,
              shortName: t.shortName,
              country: t.country,
              primaryColor: t.primaryColor,
              secondaryColor: t.secondaryColor,
              rating: Number(t.rating),
              avgGoalsScored: Number(t.avgGoalsScored),
              avgGoalsConceded: Number(t.avgGoalsConceded),
              recentForm: t.recentForm,
            }))
          : seedFallback.teams,
      standings:
        sqlStandings.length > 0
          ? sqlStandings.map((s) => ({
              leagueId: s.leagueId,
              position: s.position,
              teamId: s.teamId,
              played: s.played,
              won: s.won,
              drawn: s.drawn,
              lost: s.lost,
              gf: s.gf,
              ga: s.ga,
              points: s.points,
            }))
          : seedFallback.standings,
      fixtures:
        sqlFixtures.length > 0
          ? sqlFixtures.map((f) => ({
              id: f.id,
              externalId: f.externalId ?? undefined,
              provider: f.provider as AppStoreData['fixtures'][number]['provider'],
              leagueId: f.leagueId,
              homeTeamId: f.homeTeamId,
              awayTeamId: f.awayTeamId,
              category: f.category as AppStoreData['fixtures'][number]['category'],
              kickoffAt: f.kickoffAt,
              status: f.status as AppStoreData['fixtures'][number]['status'],
              minute: f.minute,
              homeScore: f.homeScore,
              awayScore: f.awayScore,
              popular: f.popular,
              h2hHomeEdge: Number(f.h2hHomeEdge),
              venue: f.venue,
              events: (f.events ?? []) as AppStoreData['fixtures'][number]['events'],
              externalBookmakerOdds: (f.externalBookmakerOdds ??
                undefined) as AppStoreData['fixtures'][number]['externalBookmakerOdds'],
              updatedAt: f.updatedAt.toISOString(),
            }))
          : seedFallback.fixtures,
      markets: (() => {
        if (sqlMarkets.length === 0) return seedFallback.markets;
        const loaded = sqlMarkets.map((m) => ({
          key: m.key as AppStoreData['markets'][number]['key'],
          label: m.label,
          enabled: m.enabled,
          marginPercent: Number(m.marginPercent),
          minOdds: Number(m.minOdds),
          maxOdds: Number(m.maxOdds),
        }));
        const existingKeys = new Set(loaded.map((m) => m.key));
        const additions = seedFallback.markets.filter((m) => !existingKeys.has(m.key));
        return [...loaded, ...additions];
      })(),
      bets: sqlBets
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((b) => {
          const co = cashoutByBetId.get(b.id);
          const histAmt = historyByBetId.get(b.id);
          const cashedOutAmountGhs =
            b.cashedOutAmountGhs !== null && b.cashedOutAmountGhs !== undefined
              ? Number(b.cashedOutAmountGhs)
              : b.status === 'CASHED_OUT'
                ? (co?.amount ?? histAmt ?? null)
                : null;
          const isPartialCashout =
            b.isPartialCashout ||
            (b.status === 'CASHED_OUT' && co?.quote !== null && co?.quote !== undefined
              ? co.amount < co.quote - 0.005
              : undefined);
          return {
            id: b.id,
            reference: b.reference,
            bookingCode: b.bookingCode ?? null,
            idempotencyKey: b.idempotencyKey,
            userId: b.userId,
            subAdminId: b.subAdminId,
            betType: b.betType as AppStoreData['bets'][number]['betType'],
            mode: b.mode as AppStoreData['bets'][number]['mode'],
            stakeGhs: Number(b.stakeGhs),
            combinedOdds: Number(b.combinedOdds),
            potentialWinGhs: Number(b.potentialWinGhs),
            actualPayoutGhs:
              b.actualPayoutGhs !== null && b.actualPayoutGhs !== undefined
                ? Number(b.actualPayoutGhs)
                : undefined,
            profitGhs:
              b.profitGhs !== null && b.profitGhs !== undefined
                ? Number(b.profitGhs)
                : undefined,
            voidReason: b.voidReason ?? null,
            settlementError: b.settlementError ?? null,
            status: b.status as AppStoreData['bets'][number]['status'],
            cashedOutAmountGhs,
            isPartialCashout,
            settledAt: b.settledAt,
            createdAt: b.createdAt.toISOString(),
            selections: sqlBetSels
              .filter((s) => s.betId === b.id)
              .map((s) => ({
                fixtureId: s.fixtureId,
                matchLabel: s.matchLabel,
                homeTeam: s.homeTeam ?? undefined,
                awayTeam: s.awayTeam ?? undefined,
                homeTeamLogo: s.homeTeamLogo ?? null,
                awayTeamLogo: s.awayTeamLogo ?? null,
                leagueName: s.leagueName,
                kickoffAt: s.kickoffAt ?? undefined,
                marketKey: s.marketKey as AppStoreData['bets'][number]['selections'][number]['marketKey'],
                marketLabel: s.marketLabel,
                selectionKey: s.selectionKey,
                selectionLabel: s.selectionLabel,
                oddsTaken: Number(s.oddsTaken),
                oddsSource: s.oddsSource as AppStoreData['bets'][number]['selections'][number]['oddsSource'],
                status: s.status as AppStoreData['bets'][number]['selections'][number]['status'],
                voidReason: s.voidReason ?? null,
                finalScore: s.finalScore ?? null,
                settledAt: s.settledAt ?? null,
              })),
          };
        }),
      betHistory: sqlBetHistory
        .sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime())
        .map((bh) => {
          const co = cashoutByBetId.get(bh.betId);
          return {
            id: bh.id,
            betId: bh.betId,
            userId: bh.userId,
            reference: bh.reference,
            bookingCode: bh.bookingCode,
            betType: bh.betType as BetHistoryRecord['betType'],
            mode: bh.mode as BetHistoryRecord['mode'],
            outcome: bh.outcome as BetHistoryRecord['outcome'],
            stakeGhs: Number(bh.stakeGhs),
            combinedOdds: Number(bh.combinedOdds),
            finalReturnGhs: Number(bh.finalReturnGhs),
            profitGhs: Number(bh.profitGhs ?? Number(bh.finalReturnGhs) - Number(bh.stakeGhs)),
            voidReason: bh.voidReason ?? null,
            isPartialCashout:
              bh.outcome === 'CASHED_OUT' && co?.quote !== null && co?.quote !== undefined
                ? Number(bh.finalReturnGhs) < co.quote - 0.005
                : undefined,
            selections: (bh.selectionsSnapshot ?? []) as BetHistoryRecord['selections'],
            settledAt: bh.settledAt.toISOString(),
          };
        }),
      cashoutRequests: sqlCashoutReqs
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((cr) => ({
          id: cr.id,
          betId: cr.betId,
          userId: cr.userId,
          idempotencyKey: cr.idempotencyKey,
          requestedAmountGhs: cr.requestedAmountGhs !== null ? Number(cr.requestedAmountGhs) : null,
          providerQuoteGhs: cr.providerQuoteGhs !== null ? Number(cr.providerQuoteGhs) : null,
          status: cr.status as CashoutRequestRecord['status'],
          providerNote: cr.providerNote,
          createdAt: cr.createdAt.toISOString(),
        })),
      paymentProviders:
        sqlProviders.length > 0
          ? sqlProviders.map((p) => ({
              code: p.code as AppStoreData['paymentProviders'][number]['code'],
              name: p.name,
              category: p.category as AppStoreData['paymentProviders'][number]['category'],
              enabled: p.enabled,
              mode: p.mode as AppStoreData['paymentProviders'][number]['mode'],
              supportsDirectInit: p.supportsDirectInit,
              supportsWebhook: p.supportsWebhook,
              minDepositGhs: Number(p.minDepositGhs),
              maxDepositGhs: Number(p.maxDepositGhs),
              minWithdrawGhs: Number(p.minWithdrawGhs),
              maxWithdrawGhs: Number(p.maxWithdrawGhs),
              docsUrl: p.docsUrl,
              envKeys: (p.envKeys ?? []) as string[],
              notes: p.notes,
            }))
          : seedFallback.paymentProviders,
      deposits: sqlDeposits
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((d) => ({
          id: d.id,
          reference: d.reference,
          idempotencyKey: d.idempotencyKey,
          userId: d.userId,
          providerCode: d.providerCode as AppStoreData['deposits'][number]['providerCode'],
          mode: d.mode as AppStoreData['deposits'][number]['mode'],
          amountGhs: Number(d.amountGhs),
          phone: d.phone,
          status: d.status as AppStoreData['deposits'][number]['status'],
          providerReference: d.providerReference,
          checkoutUrl: d.checkoutUrl,
          statusMessage: d.statusMessage,
          verifiedAt: d.verifiedAt,
          createdAt: d.createdAt.toISOString(),
        })),
      withdrawals: sqlWithdrawals
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((w) => ({
          id: w.id,
          reference: w.reference,
          userId: w.userId,
          providerCode: w.providerCode as AppStoreData['withdrawals'][number]['providerCode'],
          amountGhs: Number(w.amountGhs),
          accountDetails: w.accountDetails,
          status: w.status as AppStoreData['withdrawals'][number]['status'],
          reviewedBy: w.reviewedBy,
          reviewNote: w.reviewNote,
          reviewedAt: w.reviewedAt,
          createdAt: w.createdAt.toISOString(),
        })),
      webhookEvents: sqlWebhooks
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((wh) => ({
          id: wh.id,
          providerCode: wh.providerCode as AppStoreData['webhookEvents'][number]['providerCode'],
          eventType: wh.eventType,
          reference: wh.reference,
          signatureValid: wh.signatureValid,
          payload: (wh.payload ?? {}) as Record<string, unknown>,
          processingStatus:
            wh.processingStatus as AppStoreData['webhookEvents'][number]['processingStatus'],
          note: wh.note,
          createdAt: wh.createdAt.toISOString(),
        })),
      subAdmins: sqlSubAdmins.map((sa) => ({
        userId: sa.userId,
        referralCode: sa.referralCode,
        status: sa.status as AppStoreData['subAdmins'][number]['status'],
        permissions: (sa.permissions ?? []) as string[],
        platformSharePercent: Number(sa.platformSharePercent),
        agentSharePercent: Number(sa.agentSharePercent),
        createdAt: sa.createdAt.toISOString(),
      })),
      commissions: sqlCommissions
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((c) => ({
          id: c.id,
          subAdminId: c.subAdminId,
          userId: c.userId,
          betId: c.betId,
          betReference: c.betReference,
          eligibleAmountGhs: Number(c.eligibleAmountGhs),
          platformShareGhs: Number(c.platformShareGhs),
          agentShareGhs: Number(c.agentShareGhs),
          status: c.status as AppStoreData['commissions'][number]['status'],
          createdAt: c.createdAt.toISOString(),
        })),
      notifications: sqlNotifications
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((n) => ({
          id: n.id,
          userId: n.userId,
          category: n.category as AppStoreData['notifications'][number]['category'],
          title: n.title,
          message: n.message,
          readBy: (n.readBy ?? []) as string[],
          createdAt: n.createdAt.toISOString(),
        })),
      promotions:
        sqlPromos.length > 0
          ? sqlPromos.map((p) => ({
              id: p.id,
              title: p.title,
              subtitle: p.subtitle,
              description: p.description,
              code: p.code,
              category: p.category as AppStoreData['promotions'][number]['category'],
              minStakeGhs: Number(p.minStakeGhs),
              active: p.active,
              endsAt: p.endsAt,
            }))
          : seedFallback.promotions,
      supportTickets: sqlTickets
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((tk) => ({
          id: tk.id,
          userId: tk.userId,
          subject: tk.subject,
          message: tk.message,
          status: tk.status as AppStoreData['supportTickets'][number]['status'],
          adminReply: tk.adminReply,
          createdAt: tk.createdAt.toISOString(),
          updatedAt: tk.updatedAt.toISOString(),
        })),
      loginHistory: sqlLoginHistory
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((lh) => ({
          id: lh.id,
          userId: lh.userId,
          ipAddress: lh.ipAddress,
          userAgent: lh.userAgent,
          success: lh.success,
          createdAt: lh.createdAt.toISOString(),
        })),
      auditLogs: sqlAuditLogs
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((al) => ({
          id: al.id,
          actorUserId: al.actorUserId,
          actorEmail: al.actorEmail,
          action: al.action,
          targetType: al.targetType,
          targetId: al.targetId,
          details: al.details,
          createdAt: al.createdAt.toISOString(),
        })),
      withdrawalRestrictions: sqlWithdrawalRestrictions,
      withdrawalRestrictionHistory: sqlWithdrawalRestrictionHistory,
      settings: (sqlState[0]?.value ?? seedFallback.settings) as AppStoreData['settings'],
    };
  };

  try {
    return await runLoad();
  } catch (error) {
    if (getPgCode(error) === '42P01') {
      try {
        authTablesVerified = false;
        await ensureAuthTablesExist();
        return await runLoad();
      } catch (retryError) {
        console.error('Failed loading store from Cloud SQL after schema ensure:', retryError);
        throw new Error('Database query failed. Please try again later.', { cause: retryError });
      }
    }
    console.error('Failed loading store from Cloud SQL:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export interface ResetDashboardsSqlOptions {
  scope: 'ALL' | 'SUB_ADMIN';
  subAdminId?: string;
  scopedUserIds?: string[];
  clearBetsAndBookings: boolean;
  clearFinancialsAndCommissions: boolean;
  resetWallets: boolean;
  clearLogsAndSupport: boolean;
  clearNonAdminCustomers: boolean;
  salesOnly?: boolean;
  updatedSettings?: PlatformSettings;
  remainingBookingCodes?: BookingCodeRecord[];
  auditEntry: AuditLogRecord;
}

/**
 * Atomically clears operational dashboard data in PostgreSQL so Main Admin and/or
 * Sub-Admin dashboards cleanly start from 0 while preserving ADMIN and SUB_ADMIN logins.
 * When clearing a particular Sub-Admin with salesOnly=true, only that Sub-Admin's sales
 * baseline and commission records are cleared; all player bets, bet history, deposits,
 * and wallets remain completely intact.
 */
export async function resetDashboardsInSql(opts: ResetDashboardsSqlOptions): Promise<void> {
  if (!isSqlConfigured()) return;
  await ensureAuthTablesExist();
  const db = getDb();

  await withPgRetry(async () => {
    await db.transaction(async (tx) => {
      const now = new Date();
      const isAll = opts.scope === 'ALL';
      const userIds = Array.isArray(opts.scopedUserIds) ? opts.scopedUserIds.filter(Boolean) : [];

      if (!isAll && opts.salesOnly && opts.subAdminId) {
        await tx.delete(commissions).where(eq(commissions.subAdminId, opts.subAdminId));

        if (opts.updatedSettings) {
          await tx
            .insert(platformState)
            .values({
              key: 'settings',
              value: toSafeJsonb(opts.updatedSettings),
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: platformState.key,
              set: {
                value: toSafeJsonb(opts.updatedSettings),
                updatedAt: now,
              },
            });
        }

        await tx
          .insert(auditLogs)
          .values({
            id: opts.auditEntry.id,
            actorUserId: opts.auditEntry.actorUserId,
            actorEmail: opts.auditEntry.actorEmail,
            action: opts.auditEntry.action,
            targetType: opts.auditEntry.targetType,
            targetId: opts.auditEntry.targetId,
            details: opts.auditEntry.details,
            createdAt: new Date(opts.auditEntry.createdAt),
          })
          .onConflictDoNothing();
        return;
      }

      if (opts.clearBetsAndBookings) {
        if (isAll) {
          await tx.delete(betSelections);
          await tx.delete(acceptedBets);
          await tx.delete(betHistory);
          await tx.delete(cashoutRequests);
          await tx.delete(bets);
          await tx.delete(bookingCodes);
          await tx.delete(betSlips);
          await tx
            .insert(platformState)
            .values({ key: 'booking_codes', value: [], updatedAt: now })
            .onConflictDoUpdate({
              target: platformState.key,
              set: { value: [], updatedAt: now },
            });
          await tx
            .insert(platformState)
            .values({ key: 'win_celebrations', value: {}, updatedAt: now })
            .onConflictDoUpdate({
              target: platformState.key,
              set: { value: {}, updatedAt: now },
            });
        } else if (userIds.length > 0 || opts.subAdminId) {
          const betConds = [];
          if (userIds.length > 0) betConds.push(inArray(bets.userId, userIds));
          if (opts.subAdminId) betConds.push(eq(bets.subAdminId, opts.subAdminId));
          const matchingBets =
            betConds.length > 0
              ? await tx
                  .select({ id: bets.id })
                  .from(bets)
                  .where(betConds.length === 1 ? betConds[0] : or(...betConds))
              : [];
          const betIds = matchingBets.map((b) => b.id);
          if (betIds.length > 0) {
            await tx.delete(betSelections).where(inArray(betSelections.betId, betIds));
            await tx.delete(acceptedBets).where(inArray(acceptedBets.betId, betIds));
            await tx.delete(betHistory).where(inArray(betHistory.betId, betIds));
            await tx.delete(cashoutRequests).where(inArray(cashoutRequests.betId, betIds));
            await tx.delete(bets).where(inArray(bets.id, betIds));
          }
          if (userIds.length > 0) {
            await tx.delete(bookingCodes).where(inArray(bookingCodes.userId, userIds));
            await tx.delete(betSlips).where(inArray(betSlips.userId, userIds));
          }
          if (opts.remainingBookingCodes) {
            await tx
              .insert(platformState)
              .values({
                key: 'booking_codes',
                value: opts.remainingBookingCodes,
                updatedAt: now,
              })
              .onConflictDoUpdate({
                target: platformState.key,
                set: { value: opts.remainingBookingCodes, updatedAt: now },
              });
          }
        }
      }

      if (opts.clearFinancialsAndCommissions) {
        // Completed ledger rows in `transactions` are strictly immutable and NEVER deleted.
        if (isAll) {
          await tx.delete(commissions);
          await tx.delete(deposits);
          await tx.delete(withdrawals);
        } else {
          if (opts.subAdminId) {
            await tx.delete(commissions).where(eq(commissions.subAdminId, opts.subAdminId));
          }
          if (userIds.length > 0) {
            await tx.delete(commissions).where(inArray(commissions.userId, userIds));
            await tx.delete(deposits).where(inArray(deposits.userId, userIds));
            await tx.delete(withdrawals).where(inArray(withdrawals.userId, userIds));
          }
        }
      }

      if (opts.resetWallets) {
        const zeroWallet = {
          availableBalance: '0.00',
          pendingBalance: '0.00',
          totalDeposits: '0.00',
          totalWithdrawals: '0.00',
          totalStakes: '0.00',
          totalWinnings: '0.00',
          updatedAt: now,
        };
        if (isAll) {
          await tx.update(wallets).set(zeroWallet);
        } else if (userIds.length > 0) {
          await tx.update(wallets).set(zeroWallet).where(inArray(wallets.userId, userIds));
        }
      }

      if (opts.clearLogsAndSupport) {
        if (isAll) {
          await tx.delete(supportTickets);
          await tx.delete(webhookEvents);
          await tx.delete(notifications);
          await tx.delete(loginHistory);
          await tx.delete(auditLogs);
        } else if (userIds.length > 0) {
          await tx.delete(supportTickets).where(inArray(supportTickets.userId, userIds));
          await tx.delete(notifications).where(inArray(notifications.userId, userIds));
        }
      }

      if (opts.clearNonAdminCustomers) {
        if (isAll) {
          // Strictly delete only regular USER accounts; ADMIN and SUB_ADMIN logins are always preserved
          await tx.delete(users).where(eq(users.role, 'USER'));
        } else if (opts.subAdminId) {
          await tx
            .delete(users)
            .where(and(eq(users.role, 'USER'), eq(users.referredBySubAdminId, opts.subAdminId)));
        }
      }

      if (isAll && opts.updatedSettings) {
        await tx
          .insert(platformState)
          .values({
            key: 'settings',
            value: toSafeJsonb(opts.updatedSettings),
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: platformState.key,
            set: {
              value: toSafeJsonb(opts.updatedSettings),
              updatedAt: now,
            },
          });
      }

      // Always record a fresh audit log entry for the reset action
      await tx
        .insert(auditLogs)
        .values({
          id: opts.auditEntry.id,
          actorUserId: opts.auditEntry.actorUserId,
          actorEmail: opts.auditEntry.actorEmail,
          action: opts.auditEntry.action,
          targetType: opts.auditEntry.targetType,
          targetId: opts.auditEntry.targetId,
          details: opts.auditEntry.details,
          createdAt: new Date(opts.auditEntry.createdAt),
        })
        .onConflictDoNothing();
    });
  });
}

// ---------- BET HISTORY, SETTLEMENT, CASHOUT OFFERS & AUDIT SQL HELPERS ----------

export async function insertSqlBetStatusHistory(entry: BetStatusHistoryRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    await withPgRetry(() =>
      db
        .insert(betStatusHistory)
        .values({
          id: entry.id,
          betId: entry.betId,
          previousStatus: entry.previousStatus,
          newStatus: entry.newStatus,
          actorUserId: entry.actorUserId,
          actorEmail: entry.actorEmail,
          reason: entry.reason,
          metadata: toSafeJsonb(entry.metadata),
          createdAt: new Date(entry.createdAt),
        })
        .onConflictDoNothing({ target: betStatusHistory.id })
    );
  } catch (err) {
    console.warn('insertSqlBetStatusHistory failed:', err instanceof Error ? err.message : err);
  }
}

export async function upsertSqlMatchResult(input: {
  fixtureId: string;
  externalId?: string | null;
  provider: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number;
  awayScore: number;
  halftimeHomeScore?: number | null;
  halftimeAwayScore?: number | null;
  matchStatus: string;
  statusDetail?: string | null;
}): Promise<void> {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    const now = new Date();
    await withPgRetry(() =>
      db
        .insert(matchResults)
        .values({
          fixtureId: input.fixtureId,
          externalId: input.externalId ?? null,
          provider: input.provider,
          homeTeam: input.homeTeam,
          awayTeam: input.awayTeam,
          homeScore: input.homeScore,
          awayScore: input.awayScore,
          halftimeHomeScore: input.halftimeHomeScore ?? null,
          halftimeAwayScore: input.halftimeAwayScore ?? null,
          matchStatus: input.matchStatus,
          statusDetail: input.statusDetail ?? null,
          verifiedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: matchResults.fixtureId,
          set: {
            homeScore: input.homeScore,
            awayScore: input.awayScore,
            halftimeHomeScore: input.halftimeHomeScore ?? null,
            halftimeAwayScore: input.halftimeAwayScore ?? null,
            matchStatus: input.matchStatus,
            statusDetail: input.statusDetail ?? null,
            updatedAt: now,
          },
        })
    );
  } catch (err) {
    console.warn('upsertSqlMatchResult failed:', err instanceof Error ? err.message : err);
  }
}

export async function upsertSqlMarketSettlement(input: {
  id: string;
  fixtureId: string;
  marketKey: string;
  selectionKey: string;
  outcome: string;
  voidReason?: string | null;
  resultScore?: string | null;
}): Promise<void> {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    const now = new Date();
    await withPgRetry(() =>
      db
        .insert(marketSettlements)
        .values({
          id: input.id,
          fixtureId: input.fixtureId,
          marketKey: input.marketKey,
          selectionKey: input.selectionKey,
          outcome: input.outcome,
          voidReason: input.voidReason ?? null,
          resultScore: input.resultScore ?? null,
          settledAt: now,
        })
        .onConflictDoUpdate({
          target: [
            marketSettlements.fixtureId,
            marketSettlements.marketKey,
            marketSettlements.selectionKey,
          ],
          set: {
            outcome: input.outcome,
            voidReason: input.voidReason ?? null,
            resultScore: input.resultScore ?? null,
            settledAt: now,
          },
        })
    );
  } catch (err) {
    console.warn('upsertSqlMarketSettlement failed:', err instanceof Error ? err.message : err);
  }
}

export async function createSqlCashoutOffer(offer: CashoutOfferRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  const db = getDb();
  await withPgRetry(() =>
    db
      .insert(cashoutOffers)
      .values({
        id: offer.id,
        betId: offer.betId,
        userId: offer.userId,
        offeredAmountPesewas: offer.offeredAmountPesewas,
        offeredAmountGhs: offer.offeredAmountGhs.toFixed(2),
        maxQuotePesewas: offer.maxQuotePesewas,
        maxQuoteGhs: offer.maxQuoteGhs.toFixed(2),
        pricingMarginPercent: offer.pricingMarginPercent.toFixed(2),
        pricingSnapshot: toSafeJsonb(offer.pricingSnapshot),
        status: offer.status,
        expiresAt: new Date(offer.expiresAt),
        createdAt: new Date(offer.createdAt),
      })
      .onConflictDoNothing({ target: cashoutOffers.id })
  );
}

export async function findSqlCashoutOfferById(offerId: string): Promise<CashoutOfferRecord | null> {
  if (!isSqlConfigured()) return null;
  const db = getDb();
  const rows = await withPgRetry(() =>
    db.select().from(cashoutOffers).where(eq(cashoutOffers.id, offerId)).limit(1)
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    betId: r.betId,
    userId: r.userId,
    offeredAmountPesewas: r.offeredAmountPesewas,
    offeredAmountGhs: Number(r.offeredAmountGhs),
    maxQuotePesewas: r.maxQuotePesewas,
    maxQuoteGhs: Number(r.maxQuoteGhs),
    pricingMarginPercent: Number(r.pricingMarginPercent),
    pricingSnapshot: (r.pricingSnapshot ?? {}) as Record<string, unknown>,
    status: r.status as CashoutOfferRecord['status'],
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  };
}

export async function markSqlCashoutOfferStatus(
  offerId: string,
  status: CashoutOfferRecord['status']
): Promise<void> {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    await withPgRetry(() =>
      db.update(cashoutOffers).set({ status }).where(eq(cashoutOffers.id, offerId))
    );
  } catch (err) {
    console.warn('markSqlCashoutOfferStatus failed:', err instanceof Error ? err.message : err);
  }
}

export async function insertSqlCashoutTransaction(
  txRecord: CashoutTransactionRecord
): Promise<{ duplicate: boolean }> {
  if (!isSqlConfigured()) return { duplicate: false };
  const db = getDb();
  try {
    const inserted = await withPgRetry(() =>
      db
        .insert(cashoutTransactions)
        .values({
          id: txRecord.id,
          offerId: txRecord.offerId,
          betId: txRecord.betId,
          userId: txRecord.userId,
          idempotencyKey: txRecord.idempotencyKey,
          amountPesewas: txRecord.amountPesewas,
          amountGhs: txRecord.amountGhs.toFixed(2),
          maxQuotePesewas: txRecord.maxQuotePesewas,
          isPartial: txRecord.isPartial,
          walletTxId: txRecord.walletTxId,
          status: txRecord.status,
          createdAt: new Date(txRecord.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: cashoutTransactions.id })
    );
    return { duplicate: inserted.length === 0 };
  } catch (err) {
    if (getPgCode(err) === '23505') {
      return { duplicate: true };
    }
    throw err;
  }
}

export async function insertSqlBetAuditLog(entry: BetAuditLogRecord): Promise<void> {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    await withPgRetry(() =>
      db
        .insert(betAuditLogs)
        .values({
          id: entry.id,
          betId: entry.betId,
          userId: entry.userId,
          actorUserId: entry.actorUserId,
          actorEmail: entry.actorEmail,
          actorRole: entry.actorRole,
          action: entry.action,
          reason: entry.reason,
          beforeState: toSafeJsonb(entry.beforeState),
          afterState: toSafeJsonb(entry.afterState),
          createdAt: new Date(entry.createdAt),
        })
        .onConflictDoNothing({ target: betAuditLogs.id })
    );
  } catch (err) {
    console.warn('insertSqlBetAuditLog failed:', err instanceof Error ? err.message : err);
  }
}

export async function loadSqlBetDetailsForAdmin(betId: string): Promise<{
  statusHistory: BetStatusHistoryRecord[];
  cashoutTransactions: CashoutTransactionRecord[];
  auditLogs: BetAuditLogRecord[];
}> {
  if (!isSqlConfigured()) {
    return { statusHistory: [], cashoutTransactions: [], auditLogs: [] };
  }
  const db = getDb();
  const [histRows, coRows, auditRows] = await Promise.all([
    withPgRetry(() =>
      db
        .select()
        .from(betStatusHistory)
        .where(eq(betStatusHistory.betId, betId))
        .orderBy(desc(betStatusHistory.createdAt))
        .limit(50)
    ),
    withPgRetry(() =>
      db
        .select()
        .from(cashoutTransactions)
        .where(eq(cashoutTransactions.betId, betId))
        .orderBy(desc(cashoutTransactions.createdAt))
        .limit(10)
    ),
    withPgRetry(() =>
      db
        .select()
        .from(betAuditLogs)
        .where(eq(betAuditLogs.betId, betId))
        .orderBy(desc(betAuditLogs.createdAt))
        .limit(50)
    ),
  ]);

  return {
    statusHistory: histRows.map((r) => ({
      id: r.id,
      betId: r.betId,
      previousStatus: r.previousStatus,
      newStatus: r.newStatus,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      reason: r.reason,
      metadata: (r.metadata ?? {}) as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
    })),
    cashoutTransactions: coRows.map((r) => ({
      id: r.id,
      offerId: r.offerId,
      betId: r.betId,
      userId: r.userId,
      idempotencyKey: r.idempotencyKey,
      amountPesewas: r.amountPesewas,
      amountGhs: Number(r.amountGhs),
      maxQuotePesewas: r.maxQuotePesewas,
      isPartial: r.isPartial,
      walletTxId: r.walletTxId,
      status: r.status as CashoutTransactionRecord['status'],
      createdAt: r.createdAt.toISOString(),
    })),
    auditLogs: auditRows.map((r) => ({
      id: r.id,
      betId: r.betId,
      userId: r.userId,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      actorRole: r.actorRole,
      action: r.action,
      reason: r.reason,
      beforeState: (r.beforeState ?? {}) as Record<string, unknown>,
      afterState: (r.afterState ?? {}) as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function loadSqlAdminBetOverviewData(): Promise<{
  cashoutTransactions: CashoutTransactionRecord[];
  betAuditLogs: BetAuditLogRecord[];
}> {
  if (!isSqlConfigured()) {
    return { cashoutTransactions: [], betAuditLogs: [] };
  }
  const db = getDb();
  const [coRows, auditRows] = await Promise.all([
    withPgRetry(() =>
      db
        .select()
        .from(cashoutTransactions)
        .orderBy(desc(cashoutTransactions.createdAt))
        .limit(100)
    ),
    withPgRetry(() =>
      db
        .select()
        .from(betAuditLogs)
        .orderBy(desc(betAuditLogs.createdAt))
        .limit(100)
    ),
  ]);
  return {
    cashoutTransactions: coRows.map((r) => ({
      id: r.id,
      offerId: r.offerId,
      betId: r.betId,
      userId: r.userId,
      idempotencyKey: r.idempotencyKey,
      amountPesewas: r.amountPesewas,
      amountGhs: Number(r.amountGhs),
      maxQuotePesewas: r.maxQuotePesewas,
      isPartial: r.isPartial,
      walletTxId: r.walletTxId,
      status: r.status as CashoutTransactionRecord['status'],
      createdAt: r.createdAt.toISOString(),
    })),
    betAuditLogs: auditRows.map((r) => ({
      id: r.id,
      betId: r.betId,
      userId: r.userId,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      actorRole: r.actorRole,
      action: r.action,
      reason: r.reason,
      beforeState: (r.beforeState ?? {}) as Record<string, unknown>,
      afterState: (r.afterState ?? {}) as Record<string, unknown>,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

function mapSqlWithdrawalRestrictionRow(
  r: typeof withdrawalRestrictions.$inferSelect
): WithdrawalRestrictionRecord {
  return {
    userId: r.userId,
    userEmail: r.userEmail,
    userAccountId: r.userAccountId,
    userFullName: r.userFullName,
    status: (r.status === 'RESTRICTED' ? 'RESTRICTED' : 'ACTIVE') as WithdrawalAccessStatus,
    restrictionType: (r.restrictionType === 'TEMPORARY'
      ? 'TEMPORARY'
      : 'MANUAL_REVIEW') as WithdrawalRestrictionType,
    reason: r.reason,
    disclaimerMessage: r.disclaimerMessage,
    restrictedByUserId: r.restrictedByUserId,
    restrictedByEmail: r.restrictedByEmail,
    restrictedByRole: (r.restrictedByRole ?? null) as UserRole | null,
    restrictedAt: r.restrictedAt,
    updatedByUserId: r.updatedByUserId,
    updatedByEmail: r.updatedByEmail,
    updatedAt: r.updatedAt.toISOString(),
    restoredByUserId: r.restoredByUserId,
    restoredByEmail: r.restoredByEmail,
    restoredByRole: (r.restoredByRole ?? null) as UserRole | null,
    restoredAt: r.restoredAt,
    resolutionNote: r.resolutionNote,
  };
}

function mapSqlWithdrawalRestrictionHistoryRow(
  r: typeof withdrawalRestrictionHistory.$inferSelect
): WithdrawalRestrictionHistoryRecord {
  return {
    id: r.id,
    userId: r.userId,
    userEmail: r.userEmail,
    userAccountId: r.userAccountId,
    userFullName: r.userFullName,
    action: r.action as WithdrawalRestrictionAction,
    previousStatus: (r.previousStatus === 'RESTRICTED'
      ? 'RESTRICTED'
      : 'ACTIVE') as WithdrawalAccessStatus,
    newStatus: (r.newStatus === 'RESTRICTED'
      ? 'RESTRICTED'
      : 'ACTIVE') as WithdrawalAccessStatus,
    restrictionType: (r.restrictionType === 'TEMPORARY'
      ? 'TEMPORARY'
      : 'MANUAL_REVIEW') as WithdrawalRestrictionType,
    reason: r.reason,
    disclaimerMessage: r.disclaimerMessage,
    resolutionNote: r.resolutionNote,
    restrictedByUserId: r.restrictedByUserId,
    restrictedByEmail: r.restrictedByEmail,
    restrictedByRole: (r.restrictedByRole ?? null) as UserRole | null,
    restrictedAt: r.restrictedAt,
    restoredByUserId: r.restoredByUserId,
    restoredByEmail: r.restoredByEmail,
    restoredByRole: (r.restoredByRole ?? null) as UserRole | null,
    restoredAt: r.restoredAt,
    actorUserId: r.actorUserId,
    actorEmail: r.actorEmail,
    actorRole: r.actorRole as UserRole,
    createdAt: r.createdAt.toISOString(),
  };
}

let usePlatformStateForWithdrawalRestrictions = false;
const PLATFORM_STATE_WR_KEY = 'withdrawal_restrictions';
const PLATFORM_STATE_WR_HISTORY_KEY = 'withdrawal_restriction_history';

function isMissingTableOrPermError(err: unknown): boolean {
  const code = getPgCode(err);
  return code === '42P01' || code === '42501';
}

async function loadWithdrawalRestrictionsFromPlatformState(): Promise<
  WithdrawalRestrictionRecord[]
> {
  const db = getDb();
  const rows = await withPgRetry(() =>
    db
      .select()
      .from(platformState)
      .where(eq(platformState.key, PLATFORM_STATE_WR_KEY))
      .limit(1)
  );
  const val = rows[0]?.value;
  return Array.isArray(val) ? (val as WithdrawalRestrictionRecord[]) : [];
}

async function loadWithdrawalRestrictionHistoryFromPlatformState(
  limit = 300
): Promise<WithdrawalRestrictionHistoryRecord[]> {
  const db = getDb();
  const rows = await withPgRetry(() =>
    db
      .select()
      .from(platformState)
      .where(eq(platformState.key, PLATFORM_STATE_WR_HISTORY_KEY))
      .limit(1)
  );
  const val = rows[0]?.value;
  if (!Array.isArray(val)) return [];
  return (val as WithdrawalRestrictionHistoryRecord[])
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);
}

async function saveWithdrawalRestrictionToPlatformStateAtomically(
  record: WithdrawalRestrictionRecord,
  historyEntry: WithdrawalRestrictionHistoryRecord
): Promise<void> {
  const db = getDb();
  await withPgRetry(() =>
    db.transaction(async (tx) => {
      const [existingRecRows, existingHistRows] = await Promise.all([
        tx
          .select()
          .from(platformState)
          .where(eq(platformState.key, PLATFORM_STATE_WR_KEY))
          .limit(1),
        tx
          .select()
          .from(platformState)
          .where(eq(platformState.key, PLATFORM_STATE_WR_HISTORY_KEY))
          .limit(1),
      ]);

      const currentRecs = Array.isArray(existingRecRows[0]?.value)
        ? ([...(existingRecRows[0].value as WithdrawalRestrictionRecord[])] as WithdrawalRestrictionRecord[])
        : [];
      const recIdx = currentRecs.findIndex((r) => r.userId === record.userId);
      if (recIdx >= 0) currentRecs[recIdx] = record;
      else currentRecs.unshift(record);

      const currentHist = Array.isArray(existingHistRows[0]?.value)
        ? ([...(existingHistRows[0].value as WithdrawalRestrictionHistoryRecord[])] as WithdrawalRestrictionHistoryRecord[])
        : [];
      if (!currentHist.some((h) => h.id === historyEntry.id)) {
        currentHist.unshift(historyEntry);
      }
      const trimmedHist = currentHist.slice(0, 1000);

      await tx
        .insert(platformState)
        .values({
          key: PLATFORM_STATE_WR_KEY,
          value: currentRecs,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: platformState.key,
          set: { value: currentRecs, updatedAt: new Date() },
        });

      await tx
        .insert(platformState)
        .values({
          key: PLATFORM_STATE_WR_HISTORY_KEY,
          value: trimmedHist,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: platformState.key,
          set: { value: trimmedHist, updatedAt: new Date() },
        });
    })
  );
}

export async function loadSqlWithdrawalRestrictionByUserId(
  userId: string
): Promise<WithdrawalRestrictionRecord | null> {
  if (!isSqlConfigured()) return null;
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    const all = await loadWithdrawalRestrictionsFromPlatformState();
    return all.find((r) => r.userId === userId) ?? null;
  }
  const db = getDb();
  try {
    const rows = await withPgRetry(() =>
      db
        .select()
        .from(withdrawalRestrictions)
        .where(eq(withdrawalRestrictions.userId, userId))
        .limit(1)
    );
    return rows[0] ? mapSqlWithdrawalRestrictionRow(rows[0]) : null;
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      const all = await loadWithdrawalRestrictionsFromPlatformState();
      return all.find((r) => r.userId === userId) ?? null;
    }
    throw err;
  }
}

export async function loadAllSqlWithdrawalRestrictions(): Promise<WithdrawalRestrictionRecord[]> {
  if (!isSqlConfigured()) return [];
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    return loadWithdrawalRestrictionsFromPlatformState();
  }
  const db = getDb();
  try {
    const rows = await withPgRetry(() => db.select().from(withdrawalRestrictions));
    return rows.map(mapSqlWithdrawalRestrictionRow);
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      return loadWithdrawalRestrictionsFromPlatformState();
    }
    throw err;
  }
}

export async function loadSqlWithdrawalRestrictionHistory(
  limit = 300
): Promise<WithdrawalRestrictionHistoryRecord[]> {
  if (!isSqlConfigured()) return [];
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    return loadWithdrawalRestrictionHistoryFromPlatformState(limit);
  }
  const db = getDb();
  try {
    const rows = await withPgRetry(() =>
      db
        .select()
        .from(withdrawalRestrictionHistory)
        .orderBy(desc(withdrawalRestrictionHistory.createdAt))
        .limit(limit)
    );
    return rows.map(mapSqlWithdrawalRestrictionHistoryRow);
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      return loadWithdrawalRestrictionHistoryFromPlatformState(limit);
    }
    throw err;
  }
}

export async function saveSqlWithdrawalRestrictionAtomically(
  record: WithdrawalRestrictionRecord,
  historyEntry: WithdrawalRestrictionHistoryRecord
): Promise<void> {
  if (!isSqlConfigured()) return;
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    await saveWithdrawalRestrictionToPlatformStateAtomically(record, historyEntry);
    return;
  }
  const db = getDb();
  try {
    await withPgRetry(() =>
      db.transaction(async (tx) => {
        await tx
          .insert(withdrawalRestrictions)
          .values({
            userId: record.userId,
            userEmail: record.userEmail,
            userAccountId: record.userAccountId,
            userFullName: record.userFullName,
            status: record.status,
            restrictionType: record.restrictionType,
            reason: record.reason,
            disclaimerMessage: record.disclaimerMessage,
            restrictedByUserId: record.restrictedByUserId,
            restrictedByEmail: record.restrictedByEmail,
            restrictedByRole: record.restrictedByRole,
            restrictedAt: record.restrictedAt,
            updatedByUserId: record.updatedByUserId,
            updatedByEmail: record.updatedByEmail,
            updatedAt: new Date(record.updatedAt),
            restoredByUserId: record.restoredByUserId,
            restoredByEmail: record.restoredByEmail,
            restoredByRole: record.restoredByRole,
            restoredAt: record.restoredAt,
            resolutionNote: record.resolutionNote,
          })
          .onConflictDoUpdate({
            target: withdrawalRestrictions.userId,
            set: {
              userEmail: record.userEmail,
              userAccountId: record.userAccountId,
              userFullName: record.userFullName,
              status: record.status,
              restrictionType: record.restrictionType,
              reason: record.reason,
              disclaimerMessage: record.disclaimerMessage,
              restrictedByUserId: record.restrictedByUserId,
              restrictedByEmail: record.restrictedByEmail,
              restrictedByRole: record.restrictedByRole,
              restrictedAt: record.restrictedAt,
              updatedByUserId: record.updatedByUserId,
              updatedByEmail: record.updatedByEmail,
              updatedAt: new Date(record.updatedAt),
              restoredByUserId: record.restoredByUserId,
              restoredByEmail: record.restoredByEmail,
              restoredByRole: record.restoredByRole,
              restoredAt: record.restoredAt,
              resolutionNote: record.resolutionNote,
            },
          });

        await tx
          .insert(withdrawalRestrictionHistory)
          .values({
            id: historyEntry.id,
            userId: historyEntry.userId,
            userEmail: historyEntry.userEmail,
            userAccountId: historyEntry.userAccountId,
            userFullName: historyEntry.userFullName,
            action: historyEntry.action,
            previousStatus: historyEntry.previousStatus,
            newStatus: historyEntry.newStatus,
            restrictionType: historyEntry.restrictionType,
            reason: historyEntry.reason,
            disclaimerMessage: historyEntry.disclaimerMessage,
            resolutionNote: historyEntry.resolutionNote,
            restrictedByUserId: historyEntry.restrictedByUserId,
            restrictedByEmail: historyEntry.restrictedByEmail,
            restrictedByRole: historyEntry.restrictedByRole,
            restrictedAt: historyEntry.restrictedAt,
            restoredByUserId: historyEntry.restoredByUserId,
            restoredByEmail: historyEntry.restoredByEmail,
            restoredByRole: historyEntry.restoredByRole,
            restoredAt: historyEntry.restoredAt,
            actorUserId: historyEntry.actorUserId,
            actorEmail: historyEntry.actorEmail,
            actorRole: historyEntry.actorRole,
            createdAt: new Date(historyEntry.createdAt),
          })
          .onConflictDoNothing();
      })
    );
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      await saveWithdrawalRestrictionToPlatformStateAtomically(record, historyEntry);
      return;
    }
    throw err;
  }
}

export async function loadSqlUserBetsAndWallet(userId: string): Promise<{
  wallet: WalletRecord | null;
  bets: BetRecord[];
} | null> {
  if (!isDatabaseConfigured()) return null;
  const db = getDb();
  const [sqlWallets, sqlBets] = await Promise.all([
    db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
    db
      .select()
      .from(bets)
      .where(eq(bets.userId, userId))
      .orderBy(desc(bets.createdAt))
      .limit(250),
  ]);

  const betIds = sqlBets.map((b) => b.id);
  const sqlBetSels =
    betIds.length > 0
      ? await db.select().from(betSelections).where(inArray(betSelections.betId, betIds))
      : [];

  const selsByBetId = new Map<string, typeof sqlBetSels>();
  for (const s of sqlBetSels) {
    const arr = selsByBetId.get(s.betId);
    if (arr) arr.push(s);
    else selsByBetId.set(s.betId, [s]);
  }

  const w = sqlWallets[0];
  const wallet: WalletRecord | null = w
    ? {
        userId: w.userId,
        currency: 'GHS',
        availableBalance: Number(w.availableBalance),
        pendingBalance: Number(w.pendingBalance),
        totalDeposits: Number(w.totalDeposits),
        totalWithdrawals: Number(w.totalWithdrawals),
        totalStakes: Number(w.totalStakes),
        totalWinnings: Number(w.totalWinnings),
        updatedAt: w.updatedAt.toISOString(),
      }
    : null;

  const mappedBets: BetRecord[] = sqlBets.map((b) => ({
    id: b.id,
    reference: b.reference,
    bookingCode: b.bookingCode ?? null,
    idempotencyKey: b.idempotencyKey,
    userId: b.userId,
    subAdminId: b.subAdminId,
    betType: b.betType as BetRecord['betType'],
    mode: b.mode as BetRecord['mode'],
    stakeGhs: Number(b.stakeGhs),
    combinedOdds: Number(b.combinedOdds),
    potentialWinGhs: Number(b.potentialWinGhs),
    actualPayoutGhs:
      b.actualPayoutGhs !== null && b.actualPayoutGhs !== undefined
        ? Number(b.actualPayoutGhs)
        : undefined,
    profitGhs:
      b.profitGhs !== null && b.profitGhs !== undefined
        ? Number(b.profitGhs)
        : undefined,
    voidReason: b.voidReason ?? null,
    settlementError: b.settlementError ?? null,
    status: b.status as BetRecord['status'],
    cashedOutAmountGhs:
      b.cashedOutAmountGhs !== null && b.cashedOutAmountGhs !== undefined
        ? Number(b.cashedOutAmountGhs)
        : null,
    isPartialCashout: b.isPartialCashout || undefined,
    settledAt: b.settledAt,
    createdAt: b.createdAt.toISOString(),
    selections: (selsByBetId.get(b.id) ?? []).map((s) => ({
      fixtureId: s.fixtureId,
      matchLabel: s.matchLabel,
      homeTeam: s.homeTeam ?? undefined,
      awayTeam: s.awayTeam ?? undefined,
      homeTeamLogo: s.homeTeamLogo ?? null,
      awayTeamLogo: s.awayTeamLogo ?? null,
      leagueName: s.leagueName,
      kickoffAt: s.kickoffAt ?? undefined,
      marketKey: s.marketKey as BetRecord['selections'][number]['marketKey'],
      marketLabel: s.marketLabel,
      selectionKey: s.selectionKey,
      selectionLabel: s.selectionLabel,
      oddsTaken: Number(s.oddsTaken),
      oddsSource: s.oddsSource as BetRecord['selections'][number]['oddsSource'],
      status: s.status as BetRecord['selections'][number]['status'],
      voidReason: s.voidReason ?? null,
      finalScore: s.finalScore ?? null,
      settledAt: s.settledAt ?? null,
    })),
  }));

  return { wallet, bets: mappedBets };
}



