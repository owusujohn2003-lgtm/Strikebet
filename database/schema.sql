-- STRIKEBET Production PostgreSQL / Supabase Migration Schema
-- Includes strict relational constraints, double-entry ledger, RBAC, and Row-Level Security (RLS).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users & Auth
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'SUB_ADMIN', 'ADMIN')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'SELF_EXCLUDED')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  referred_by_sub_admin_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Profiles & Responsible Gambling / KYC
CREATE TABLE profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT,
  date_of_birth DATE,
  age_verified BOOLEAN NOT NULL DEFAULT FALSE,
  kyc_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (kyc_status IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED')),
  kyc_id_type TEXT,
  kyc_id_number_masked TEXT,
  daily_deposit_limit_ghs NUMERIC(14,2) NOT NULL DEFAULT 5000.00,
  daily_loss_limit_ghs NUMERIC(14,2) NOT NULL DEFAULT 2000.00,
  self_excluded_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Wallets (Cached aggregates reconciled against double-entry ledger)
CREATE TABLE wallets (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  currency TEXT NOT NULL DEFAULT 'GHS',
  available_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (available_balance >= 0),
  pending_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (pending_balance >= 0),
  total_deposits NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_withdrawals NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_stakes NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_winnings NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Double-Entry Ledger Transactions (Immutable)
CREATE TABLE transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('DEPOSIT', 'WITHDRAWAL_HOLD', 'WITHDRAWAL_RELEASE', 'WITHDRAWAL_PAID', 'BET_STAKE', 'BET_WIN', 'BET_REFUND', 'COMMISSION_CREDIT', 'ADMIN_ADJUSTMENT')),
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  amount_ghs NUMERIC(14,2) NOT NULL CHECK (amount_ghs > 0),
  balance_before_ghs NUMERIC(14,2) NOT NULL,
  balance_after_ghs NUMERIC(14,2) NOT NULL,
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Leagues & Teams
CREATE TABLE leagues (
  id TEXT PRIMARY KEY,
  external_id TEXT,
  provider TEXT NOT NULL DEFAULT 'CATALOG',
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('FOOTBALL', 'VIRTUAL', 'EGAMES')),
  badge_code TEXT NOT NULL,
  accent_color TEXT NOT NULL,
  priority INT NOT NULL DEFAULT 100
);

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  external_id TEXT,
  provider TEXT NOT NULL DEFAULT 'CATALOG',
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  country TEXT NOT NULL,
  primary_color TEXT NOT NULL,
  secondary_color TEXT NOT NULL,
  rating NUMERIC(6,2) NOT NULL DEFAULT 1500.00,
  avg_goals_scored NUMERIC(5,2) NOT NULL DEFAULT 1.40,
  avg_goals_conceded NUMERIC(5,2) NOT NULL DEFAULT 1.20,
  recent_form TEXT NOT NULL DEFAULT 'WDLWW'
);

-- 6. Fixtures, Markets & Odds
CREATE TABLE fixtures (
  id TEXT PRIMARY KEY,
  external_id TEXT,
  provider TEXT NOT NULL DEFAULT 'CATALOG',
  league_id TEXT NOT NULL REFERENCES leagues(id),
  home_team_id TEXT NOT NULL REFERENCES teams(id),
  away_team_id TEXT NOT NULL REFERENCES teams(id),
  category TEXT NOT NULL CHECK (category IN ('FOOTBALL', 'VIRTUAL', 'EGAMES')),
  kickoff_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('UPCOMING', 'LIVE', 'HT', 'FT', 'POSTPONED', 'CANCELLED')),
  minute INT NOT NULL DEFAULT 0,
  home_score INT NOT NULL DEFAULT 0,
  away_score INT NOT NULL DEFAULT 0,
  popular BOOLEAN NOT NULL DEFAULT FALSE,
  h2h_home_edge NUMERIC(5,3) NOT NULL DEFAULT 0.000,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE markets (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  margin_percent NUMERIC(5,2) NOT NULL DEFAULT 6.00,
  min_odds NUMERIC(6,2) NOT NULL DEFAULT 1.05,
  max_odds NUMERIC(8,2) NOT NULL DEFAULT 250.00
);

CREATE TABLE odds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fixture_id TEXT NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
  market_key TEXT NOT NULL REFERENCES markets(key),
  selection_key TEXT NOT NULL,
  selection_label TEXT NOT NULL,
  odds_value NUMERIC(8,2) NOT NULL,
  probability NUMERIC(6,4) NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('INDEPENDENT_ENGINE', 'EXTERNAL_PROVIDER')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (fixture_id, market_key, selection_key, source)
);

-- 7. Bets & Selections
CREATE TABLE bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  sub_admin_id UUID REFERENCES users(id),
  bet_type TEXT NOT NULL CHECK (bet_type IN ('SINGLE', 'MULTIPLE')),
  mode TEXT NOT NULL CHECK (mode IN ('SANDBOX', 'LIVE')),
  stake_ghs NUMERIC(14,2) NOT NULL CHECK (stake_ghs > 0),
  combined_odds NUMERIC(12,4) NOT NULL,
  potential_win_ghs NUMERIC(14,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'WON', 'LOST', 'CANCELLED')),
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE bet_selections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id UUID NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
  fixture_id TEXT NOT NULL REFERENCES fixtures(id),
  market_key TEXT NOT NULL,
  selection_key TEXT NOT NULL,
  selection_label TEXT NOT NULL,
  odds_taken NUMERIC(8,2) NOT NULL,
  odds_source TEXT NOT NULL CHECK (odds_source IN ('INDEPENDENT_ENGINE', 'EXTERNAL_PROVIDER')),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'WON', 'LOST', 'VOID'))
);

-- 8. Payment Providers, Deposits, Withdrawals, Webhooks
CREATE TABLE payment_providers (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('AGGREGATOR', 'MOBILE_MONEY')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  mode TEXT NOT NULL DEFAULT 'SANDBOX' CHECK (mode IN ('SANDBOX', 'LIVE')),
  supports_direct_init BOOLEAN NOT NULL DEFAULT TRUE,
  supports_webhook BOOLEAN NOT NULL DEFAULT TRUE,
  min_deposit_ghs NUMERIC(12,2) NOT NULL DEFAULT 5.00,
  max_deposit_ghs NUMERIC(12,2) NOT NULL DEFAULT 50000.00,
  min_withdraw_ghs NUMERIC(12,2) NOT NULL DEFAULT 20.00,
  max_withdraw_ghs NUMERIC(12,2) NOT NULL DEFAULT 25000.00,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  provider_code TEXT NOT NULL REFERENCES payment_providers(code),
  mode TEXT NOT NULL CHECK (mode IN ('SANDBOX', 'LIVE')),
  amount_ghs NUMERIC(14,2) NOT NULL CHECK (amount_ghs > 0),
  phone TEXT,
  status TEXT NOT NULL CHECK (status IN ('INITIATED', 'PENDING', 'VERIFIED', 'FAILED', 'REFUNDED')),
  provider_reference TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  provider_code TEXT NOT NULL REFERENCES payment_providers(code),
  amount_ghs NUMERIC(14,2) NOT NULL CHECK (amount_ghs > 0),
  account_details TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'PAID')),
  reviewed_by UUID REFERENCES users(id),
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_code TEXT NOT NULL REFERENCES payment_providers(code),
  event_type TEXT NOT NULL,
  reference TEXT,
  signature_valid BOOLEAN NOT NULL,
  payload JSONB NOT NULL,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('PROCESSED', 'DUPLICATE', 'REJECTED', 'ERROR')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Admins, Sub-Admins & 70/30 Commissions
CREATE TABLE admins (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  permissions JSONB NOT NULL DEFAULT '["ALL"]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sub_admins (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  referral_code TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  permissions JSONB NOT NULL DEFAULT '["VIEW_USERS","VIEW_PAYMENTS","VIEW_COMMISSIONS"]'::jsonb,
  platform_share_percent NUMERIC(5,2) NOT NULL DEFAULT 30.00,
  agent_share_percent NUMERIC(5,2) NOT NULL DEFAULT 70.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sub_admin_id UUID NOT NULL REFERENCES users(id),
  bet_id UUID NOT NULL REFERENCES bets(id),
  eligible_amount_ghs NUMERIC(14,2) NOT NULL,
  platform_share_ghs NUMERIC(14,2) NOT NULL,
  agent_share_ghs NUMERIC(14,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACCRUED' CHECK (status IN ('ACCRUED', 'PAID')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Notifications, Login History & Audit Logs
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('DEPOSIT', 'WITHDRAWAL', 'BET', 'VERIFICATION', 'PROMO', 'ADMIN')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row-Level Security (RLS) Examples for Supabase / PostgreSQL
ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bets ENABLE ROW LEVEL SECURITY;
ALTER TABLE deposits ENABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY wallets_self_read ON wallets FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY transactions_self_read ON transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY bets_self_read ON bets FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY deposits_self_read ON deposits FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY withdrawals_self_read ON withdrawals FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY commissions_sub_admin_read ON commissions FOR SELECT USING (auth.uid() = sub_admin_id);
CREATE POLICY notifications_self_read ON notifications FOR SELECT USING (user_id IS NULL OR auth.uid() = user_id);
