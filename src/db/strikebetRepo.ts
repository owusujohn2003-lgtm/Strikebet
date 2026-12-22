import { eq, sql } from 'drizzle-orm';
import { createPool, getDb, isDatabaseConfigured } from './index.ts';
import {
  auditLogs,
  betSelections,
  bets,
  commissions,
  deposits,
  fixtures,
  leagues,
  loginHistory,
  markets,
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
  wallets,
  webhookEvents,
  withdrawals,
} from './schema.ts';
import type { AppStoreData, UserRecord, WalletRecord } from '../../server/types.ts';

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

function getPgCode(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string' && direct) return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === 'string' && nested) return nested;
  }
  return '';
}

/**
 * Ensures core authentication tables (`users`, `wallets`) exist in PostgreSQL
 * without ever dropping or altering existing data. Prevents `42P01` failures
 * when a fresh PostgreSQL database is connected on Vercel before a manual push.
 */
export async function ensureAuthTablesExist(): Promise<void> {
  if (!isSqlConfigured() || authTablesVerified) return;
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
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
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'GHS',
      available_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      pending_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_deposits NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_withdrawals NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_stakes NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_winnings NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  authTablesVerified = true;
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
        .onConflictDoUpdate({
          target: wallets.userId,
          set: {
            availableBalance: String(w.availableBalance),
            pendingBalance: String(w.pendingBalance),
            totalDeposits: String(w.totalDeposits),
            totalWithdrawals: String(w.totalWithdrawals),
            totalStakes: String(w.totalStakes),
            totalWinnings: String(w.totalWinnings),
            updatedAt: new Date(w.updatedAt),
          },
        });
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

export async function findSqlUserAndWalletById(
  userId: string
): Promise<{ user: UserRecord; wallet: WalletRecord | null } | null> {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [userRows, walletRows] = await Promise.all([
      db.select().from(users).where(eq(users.id, userId)).limit(1),
      db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
    ]);
    const userRow = userRows[0];
    if (!userRow) return null;
    return {
      user: mapSqlUserRow(userRow),
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null,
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
): Promise<{ user: UserRecord; wallet: WalletRecord | null } | null> {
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
    const walletRows = await db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, userRow.id))
      .limit(1);
    return {
      user: mapSqlUserRow(userRow),
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null,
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
  const db = getDb();
  try {
    await db
      .insert(platformState)
      .values({
        key: 'settings',
        value: store.settings,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformState.key,
        set: { value: store.settings, updatedAt: new Date() },
      });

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
    }

    for (const w of store.wallets) {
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
        .onConflictDoUpdate({
          target: wallets.userId,
          set: {
            availableBalance: String(w.availableBalance),
            pendingBalance: String(w.pendingBalance),
            totalDeposits: String(w.totalDeposits),
            totalWithdrawals: String(w.totalWithdrawals),
            totalStakes: String(w.totalStakes),
            totalWinnings: String(w.totalWinnings),
            updatedAt: new Date(w.updatedAt),
          },
        });
    }

    for (const tx of store.transactions.slice(0, 100)) {
      await db
        .insert(transactions)
        .values({
          id: tx.id,
          reference: tx.reference,
          idempotencyKey: tx.idempotencyKey,
          userId: tx.userId,
          type: tx.type,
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
          set: { status: sa.status },
        });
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
        .onConflictDoNothing({ target: commissions.id });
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
    console.error('Cloud SQL sync failed:', error);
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
  try {
    const sqlUsers = await db.select().from(users);
    if (sqlUsers.length === 0) {
      await syncStoreSnapshotToSql(seedFallback);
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
    ]);

    return {
      users: sqlUsers.map((u) => ({
        id: u.id,
        accountId: u.accountId,
        email: u.email,
        passwordHash: u.passwordHash,
        role: u.role as AppStoreData['users'][number]['role'],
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
      markets:
        sqlMarkets.length > 0
          ? sqlMarkets.map((m) => ({
              key: m.key as AppStoreData['markets'][number]['key'],
              label: m.label,
              enabled: m.enabled,
              marginPercent: Number(m.marginPercent),
              minOdds: Number(m.minOdds),
              maxOdds: Number(m.maxOdds),
            }))
          : seedFallback.markets,
      bets: sqlBets
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((b) => ({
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
      settings: (sqlState[0]?.value ?? seedFallback.settings) as AppStoreData['settings'],
    };
  } catch (error) {
    console.error('Failed loading store from Cloud SQL:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
