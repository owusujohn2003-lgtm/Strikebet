import { createPool, isDatabaseConfigured } from './index.ts';
import { ensureAuthTablesExist } from './strikebetRepo.ts';
import { fromPesewas, toPesewas } from '../../server/bettingEngine.ts';
import type {
  BetHistoryRecord,
  BetRecord,
  CashoutRequestRecord,
  CashoutTransactionRecord,
  FinancialSecurityAlertRecord,
  LedgerTransaction,
  LedgerTxStatus,
  LedgerTxType,
  SecurityAlertSeverity,
  SecurityAlertType,
  WalletRecord,
  WithdrawalRecord,
} from '../../server/types.ts';

function toSafeJsonb<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value ?? {})) as T;
  } catch {
    return {} as T;
  }
}

function getPgCode(err: unknown): string {
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return '';
}

function isRetryableTxError(err: unknown): boolean {
  const code = getPgCode(err);
  return code === '40P01' || code === '40001' || code === '57P01' || code === '08006';
}

async function runWithTxRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableTxError(err)) throw err;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 120 * attempt));
    }
  }
}

function mapPgWalletRow(row: Record<string, unknown>): WalletRecord {
  return {
    userId: String(row.user_id),
    currency: 'GHS',
    availableBalance: Number(row.available_balance ?? 0),
    pendingBalance: Number(row.pending_balance ?? 0),
    totalDeposits: Number(row.total_deposits ?? 0),
    totalWithdrawals: Number(row.total_withdrawals ?? 0),
    totalStakes: Number(row.total_stakes ?? 0),
    totalWinnings: Number(row.total_winnings ?? 0),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function mapPgTxRow(row: Record<string, unknown>): LedgerTransaction {
  return {
    id: String(row.id),
    reference: String(row.reference),
    idempotencyKey: String(row.idempotency_key),
    userId: String(row.user_id),
    userEmail: row.user_email ? String(row.user_email) : undefined,
    type: String(row.type) as LedgerTxType,
    status: (row.status ? String(row.status) : 'COMPLETED') as LedgerTxStatus,
    direction: (row.direction ? String(row.direction) : 'CREDIT') as LedgerTransaction['direction'],
    relatedBetId: row.related_bet_id ? String(row.related_bet_id) : null,
    adminId: row.admin_id ? String(row.admin_id) : null,
    debitAccount: String(row.debit_account),
    creditAccount: String(row.credit_account),
    amountGhs: Number(row.amount_ghs ?? 0),
    balanceBeforeGhs: Number(row.balance_before_ghs ?? 0),
    balanceAfterGhs: Number(row.balance_after_ghs ?? 0),
    description: String(row.description ?? ''),
    metadata: (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<
      string,
      unknown
    >,
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
  };
}

function mapPgAlertRow(row: Record<string, unknown>): FinancialSecurityAlertRecord {
  return {
    id: String(row.id),
    alertType: String(row.alert_type) as SecurityAlertType,
    severity: String(row.severity || 'HIGH') as SecurityAlertSeverity,
    userId: row.user_id ? String(row.user_id) : null,
    userEmail: row.user_email ? String(row.user_email) : null,
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    relatedEntityId: row.related_entity_id ? String(row.related_entity_id) : null,
    title: String(row.title ?? ''),
    details: String(row.details ?? ''),
    metadata: (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<
      string,
      unknown
    >,
    status: (row.status === 'RESOLVED' ? 'RESOLVED' : 'OPEN'),
    resolvedBy: row.resolved_by ? String(row.resolved_by) : null,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
  };
}

// ============================================================================
// 1. ATOMIC BET PLACEMENT + IMMEDIATE STAKE DEDUCTION (FOR UPDATE)
// ============================================================================

export interface AtomicPlaceBetInput {
  bet: BetRecord;
  userEmail: string;
  txId: string;
  txReference: string;
  txDescription: string;
  txMetadata: Record<string, unknown>;
}

export interface AtomicPlaceBetResult {
  ok: boolean;
  duplicate: boolean;
  code?: 'INSUFFICIENT_BALANCE' | 'DUPLICATE_BET';
  error?: string;
  existingBetId?: string;
  availableBalanceGhs?: number;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}

export async function placeSqlBetAtomically(
  input: AtomicPlaceBetInput
): Promise<AtomicPlaceBetResult> {
  if (!isDatabaseConfigured()) {
    return { ok: true, duplicate: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Idempotency guard on bets table
      const existingBetRes = await client.query(
        'SELECT id, user_id FROM bets WHERE idempotency_key = $1 LIMIT 1',
        [input.bet.idempotencyKey]
      );
      if (existingBetRes.rows[0]) {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.bet.userId,
        ]);
        const tRes = await client.query(
          'SELECT * FROM transactions WHERE related_bet_id = $1 AND type = $2 LIMIT 1',
          [existingBetRes.rows[0].id, 'BET_STAKE']
        );
        await client.query('COMMIT');
        return {
          ok: true,
          duplicate: true,
          code: 'DUPLICATE_BET',
          existingBetId: String(existingBetRes.rows[0].id),
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: tRes.rows[0] ? mapPgTxRow(tRes.rows[0]) : null,
        };
      }

      // 2. Lock user's wallet row FOR UPDATE to prevent concurrent double-spend
      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.bet.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.bet.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const stakePesewas = toPesewas(input.bet.stakeGhs);
      const totalStakesPesewas = toPesewas(Number(wRow.total_stakes ?? 0));

      if (stakePesewas <= 0) {
        await client.query('ROLLBACK');
        return {
          ok: false,
          duplicate: false,
          code: 'INSUFFICIENT_BALANCE',
          error: 'Stake amount must be greater than zero.',
          availableBalanceGhs: fromPesewas(beforePesewas),
          wallet: mapPgWalletRow(wRow),
          tx: null,
        };
      }

      if (beforePesewas < stakePesewas) {
        await client.query('ROLLBACK');
        return {
          ok: false,
          duplicate: false,
          code: 'INSUFFICIENT_BALANCE',
          error: `Insufficient available balance (GH₵${fromPesewas(beforePesewas).toFixed(2)} available, GH₵${fromPesewas(stakePesewas).toFixed(2)} required).`,
          availableBalanceGhs: fromPesewas(beforePesewas),
          wallet: mapPgWalletRow(wRow),
          tx: null,
        };
      }

      const afterPesewas = beforePesewas - stakePesewas;
      const newTotalStakesPesewas = totalStakesPesewas + stakePesewas;
      const now = new Date();
      const stakeGhs = fromPesewas(stakePesewas);
      const beforeGhs = fromPesewas(beforePesewas);
      const afterGhs = fromPesewas(afterPesewas);

      // 3. Deduct wallet balance immediately & atomically
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_stakes = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [afterGhs.toFixed(2), fromPesewas(newTotalStakesPesewas).toFixed(2), now, input.bet.userId]
      );

      // 4. Insert bet + selections + accepted_bet
      await client.query(
        `INSERT INTO bets (
          id, reference, booking_code, idempotency_key, user_id, sub_admin_id,
          bet_type, mode, stake_ghs, combined_odds, potential_win_ghs,
          actual_payout_ghs, profit_ghs, is_partial_cashout, status, settled_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          input.bet.id,
          input.bet.reference,
          input.bet.bookingCode ?? null,
          input.bet.idempotencyKey,
          input.bet.userId,
          input.bet.subAdminId,
          input.bet.betType,
          input.bet.mode,
          stakeGhs.toFixed(2),
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          '0.00',
          '0.00',
          false,
          'PENDING',
          null,
          new Date(input.bet.createdAt),
        ]
      );

      for (const s of input.bet.selections) {
        await client.query(
          `INSERT INTO bet_selections (
            bet_id, fixture_id, match_label, home_team, away_team,
            home_team_logo, away_team_logo, league_name, kickoff_at,
            market_key, market_label, selection_key, selection_label,
            odds_taken, odds_source, status, void_reason, final_score, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
          [
            input.bet.id,
            s.fixtureId,
            s.matchLabel,
            s.homeTeam ?? null,
            s.awayTeam ?? null,
            s.homeTeamLogo ?? null,
            s.awayTeamLogo ?? null,
            s.leagueName,
            s.kickoffAt ?? null,
            s.marketKey,
            s.marketLabel,
            s.selectionKey,
            s.selectionLabel,
            Number(s.oddsTaken).toFixed(2),
            s.oddsSource,
            s.status,
            s.voidReason ?? null,
            s.finalScore ?? null,
            s.settledAt ?? null,
          ]
        );
      }

      await client.query(
        `INSERT INTO accepted_bets (
          id, bet_id, booking_code, user_id, reference, mode, bet_type,
          stake_ghs, combined_odds, potential_return_ghs, status, accepted_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (id) DO NOTHING`,
        [
          `acc_${input.bet.id}`,
          input.bet.id,
          input.bet.bookingCode ?? null,
          input.bet.userId,
          input.bet.reference,
          input.bet.mode,
          input.bet.betType,
          stakeGhs.toFixed(2),
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          'PENDING',
          now,
        ]
      );

      // 5. Record immutable stake deduction in transactions ledger + wallet_transactions
      const stakeIdemKey = `stake:${input.bet.id}`;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          stakeIdemKey,
          input.bet.userId,
          input.userEmail,
          'BET_STAKE',
          'COMPLETED',
          'DEBIT',
          input.bet.id,
          null,
          `USER_WALLET:${input.bet.userId}`,
          'HOUSE_OPEN_BETS_ESCROW',
          stakeGhs.toFixed(2),
          beforeGhs.toFixed(2),
          afterGhs.toFixed(2),
          input.txDescription,
          JSON.stringify(toSafeJsonb({ ...input.txMetadata, betId: input.bet.id })),
          now,
        ]
      );

      await client.query(
        `INSERT INTO wallet_transactions (
          id, user_id, bet_id, reference, idempotency_key, tx_type,
          amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
          description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          `wtx_${input.txId}`,
          input.bet.userId,
          input.bet.id,
          input.txReference,
          stakeIdemKey,
          'BET_STAKE',
          -stakePesewas,
          stakeGhs.toFixed(2),
          beforePesewas,
          afterPesewas,
          input.txDescription,
          JSON.stringify(toSafeJsonb({ ...input.txMetadata, betId: input.bet.id })),
          now,
        ]
      );

      await client.query('COMMIT');
      return {
        ok: true,
        duplicate: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0]),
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
  });
}

// ============================================================================
// 2. ATOMIC IDEMPOTENT BET SETTLEMENT (WON / LOST / VOID / CANCELLED)
// ============================================================================

export interface AtomicSettleBetInput {
  bet: BetRecord;
  outcome: 'WON' | 'LOST' | 'VOID' | 'CANCELLED';
  payoutPesewas: number;
  userEmail: string;
  adminId: string | null;
  reason: string;
  txId: string;
  txReference: string;
  historyEntry?: BetHistoryRecord | null;
}

export interface AtomicSettleBetResult {
  alreadySettled: boolean;
  currentStatus: string;
  creditedGhs: number;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}

export async function settleSqlBetAtomically(
  input: AtomicSettleBetInput
): Promise<AtomicSettleBetResult> {
  if (!isDatabaseConfigured()) {
    return {
      alreadySettled: false,
      currentStatus: input.outcome,
      creditedGhs: input.outcome === 'LOST' ? 0 : fromPesewas(input.payoutPesewas),
      wallet: null,
      tx: null,
    };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Ensure bet exists in SQL (covers legacy in-memory seeded bets)
      await client.query(
        `INSERT INTO bets (
          id, reference, booking_code, idempotency_key, user_id, sub_admin_id,
          bet_type, mode, stake_ghs, combined_odds, potential_win_ghs,
          actual_payout_ghs, profit_ghs, status, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'PENDING',$14)
        ON CONFLICT (id) DO NOTHING`,
        [
          input.bet.id,
          input.bet.reference,
          input.bet.bookingCode ?? null,
          input.bet.idempotencyKey,
          input.bet.userId,
          input.bet.subAdminId,
          input.bet.betType,
          input.bet.mode,
          Number(input.bet.stakeGhs).toFixed(2),
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          '0.00',
          '0.00',
          new Date(input.bet.createdAt),
        ]
      );

      // Lock bet row FOR UPDATE — guarantees strictly single settlement
      const betRes = await client.query('SELECT * FROM bets WHERE id = $1 FOR UPDATE', [
        input.bet.id,
      ]);
      const lockedBet = betRes.rows[0];
      if (!lockedBet || String(lockedBet.status) !== 'PENDING') {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.bet.userId,
        ]);
        await client.query('COMMIT');
        return {
          alreadySettled: true,
          currentStatus: lockedBet ? String(lockedBet.status) : 'UNKNOWN',
          creditedGhs: 0,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null,
        };
      }

      const isVoidOrCancel = input.outcome === 'VOID' || input.outcome === 'CANCELLED';
      const normalizedOutcome = isVoidOrCancel ? 'VOID' : input.outcome;
      const settlementIdemKey =
        normalizedOutcome === 'WON'
          ? `win:${input.bet.id}`
          : normalizedOutcome === 'VOID'
            ? `void:${input.bet.id}`
            : `lost:${input.bet.id}`;

      // Second layer idempotency guard: check if a payout/refund ledger entry already exists for this bet
      if (normalizedOutcome === 'WON' || normalizedOutcome === 'VOID') {
        const existingPayout = await client.query(
          `SELECT * FROM transactions
           WHERE idempotency_key IN ($1, $2, $3)
              OR (related_bet_id = $4 AND type IN ('BET_WIN', 'BET_REFUND', 'BET_CASHOUT'))
           LIMIT 1`,
          [`win:${input.bet.id}`, `void:${input.bet.id}`, `refund:${input.bet.id}`, input.bet.id]
        );
        if (existingPayout.rows[0]) {
          const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
            input.bet.userId,
          ]);
          await client.query('COMMIT');
          return {
            alreadySettled: true,
            currentStatus: String(lockedBet.status),
            creditedGhs: 0,
            wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
            tx: mapPgTxRow(existingPayout.rows[0]),
          };
        }
      }

      // Lock user wallet FOR UPDATE
      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.bet.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.bet.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const totalWinningsPesewas = toPesewas(Number(wRow.total_winnings ?? 0));
      const totalStakesPesewas = toPesewas(Number(wRow.total_stakes ?? 0));
      const stakePesewas = toPesewas(input.bet.stakeGhs);
      const effectivePayoutPesewas =
        normalizedOutcome === 'WON'
          ? Math.max(0, Math.round(input.payoutPesewas))
          : normalizedOutcome === 'VOID'
            ? stakePesewas
            : 0;
      const effectivePayoutGhs = fromPesewas(effectivePayoutPesewas);
      const profitGhs = fromPesewas(effectivePayoutPesewas - stakePesewas);
      const now = new Date();
      const settledAtIso = input.bet.settledAt ?? now.toISOString();

      let updatedWalletRow = wRow;
      let insertedTxRow: Record<string, unknown> | null = null;
      let creditedGhs = 0;

      if (normalizedOutcome === 'WON' && effectivePayoutPesewas > 0) {
        const afterPesewas = beforePesewas + effectivePayoutPesewas;
        const newTotalWinnings = totalWinningsPesewas + effectivePayoutPesewas;

        const wUpd = await client.query(
          `UPDATE wallets
           SET available_balance = $1,
               total_winnings = $2,
               updated_at = $3
           WHERE user_id = $4
           RETURNING *`,
          [
            fromPesewas(afterPesewas).toFixed(2),
            fromPesewas(newTotalWinnings).toFixed(2),
            now,
            input.bet.userId,
          ]
        );
        updatedWalletRow = wUpd.rows[0];

        const txRes = await client.query(
          `INSERT INTO transactions (
            id, reference, idempotency_key, user_id, user_email, type, status, direction,
            related_bet_id, admin_id, debit_account, credit_account,
            amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
          RETURNING *`,
          [
            input.txId,
            input.txReference,
            settlementIdemKey,
            input.bet.userId,
            input.userEmail,
            'BET_WIN',
            'COMPLETED',
            'CREDIT',
            input.bet.id,
            input.adminId,
            'HOUSE_PAYOUT_POOL',
            `USER_WALLET:${input.bet.userId}`,
            effectivePayoutGhs.toFixed(2),
            fromPesewas(beforePesewas).toFixed(2),
            fromPesewas(afterPesewas).toFixed(2),
            `Winning bet payout · ${input.bet.reference}`,
            JSON.stringify(
              toSafeJsonb({
                betId: input.bet.id,
                betReference: input.bet.reference,
                stakeGhs: input.bet.stakeGhs,
                combinedOdds: input.bet.combinedOdds,
                totalPayoutGhs: effectivePayoutGhs,
                profitGhs,
                settlementStatus: 'WON',
                reason: input.reason,
              })
            ),
            now,
          ]
        );
        insertedTxRow = txRes.rows[0];
        creditedGhs = effectivePayoutGhs;

        await client.query(
          `INSERT INTO wallet_transactions (
            id, user_id, bet_id, reference, idempotency_key, tx_type,
            amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
            description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
          ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            `wtx_${input.txId}`,
            input.bet.userId,
            input.bet.id,
            input.txReference,
            settlementIdemKey,
            'BET_WIN',
            effectivePayoutPesewas,
            effectivePayoutGhs.toFixed(2),
            beforePesewas,
            afterPesewas,
            `Winning bet payout · ${input.bet.reference}`,
            JSON.stringify(toSafeJsonb({ betId: input.bet.id, reason: input.reason })),
            now,
          ]
        );
      } else if (normalizedOutcome === 'VOID' && effectivePayoutPesewas > 0) {
        const afterPesewas = beforePesewas + effectivePayoutPesewas;
        const newTotalStakes = Math.max(0, totalStakesPesewas - effectivePayoutPesewas);

        const wUpd = await client.query(
          `UPDATE wallets
           SET available_balance = $1,
               total_stakes = $2,
               updated_at = $3
           WHERE user_id = $4
           RETURNING *`,
          [
            fromPesewas(afterPesewas).toFixed(2),
            fromPesewas(newTotalStakes).toFixed(2),
            now,
            input.bet.userId,
          ]
        );
        updatedWalletRow = wUpd.rows[0];

        const txRes = await client.query(
          `INSERT INTO transactions (
            id, reference, idempotency_key, user_id, user_email, type, status, direction,
            related_bet_id, admin_id, debit_account, credit_account,
            amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
          RETURNING *`,
          [
            input.txId,
            input.txReference,
            settlementIdemKey,
            input.bet.userId,
            input.userEmail,
            'BET_REFUND',
            'COMPLETED',
            'CREDIT',
            input.bet.id,
            input.adminId,
            'HOUSE_OPEN_BETS_ESCROW',
            `USER_WALLET:${input.bet.userId}`,
            effectivePayoutGhs.toFixed(2),
            fromPesewas(beforePesewas).toFixed(2),
            fromPesewas(afterPesewas).toFixed(2),
            `${input.outcome === 'CANCELLED' ? 'Cancelled' : 'Void'} bet refund · ${input.bet.reference}`,
            JSON.stringify(
              toSafeJsonb({
                betId: input.bet.id,
                betReference: input.bet.reference,
                stakeGhs: input.bet.stakeGhs,
                settlementStatus: input.outcome,
                reason: input.reason,
              })
            ),
            now,
          ]
        );
        insertedTxRow = txRes.rows[0];
        creditedGhs = effectivePayoutGhs;

        await client.query(
          `INSERT INTO wallet_transactions (
            id, user_id, bet_id, reference, idempotency_key, tx_type,
            amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
            description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
          ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            `wtx_${input.txId}`,
            input.bet.userId,
            input.bet.id,
            input.txReference,
            settlementIdemKey,
            'BET_REFUND',
            effectivePayoutPesewas,
            effectivePayoutGhs.toFixed(2),
            beforePesewas,
            afterPesewas,
            `Void bet refund · ${input.bet.reference}`,
            JSON.stringify(toSafeJsonb({ betId: input.bet.id, reason: input.reason })),
            now,
          ]
        );
      }

      // Update bet row atomically
      await client.query(
        `UPDATE bets
         SET status = $1,
             combined_odds = $2,
             potential_win_ghs = $3,
             actual_payout_ghs = $4,
             profit_ghs = $5,
             void_reason = $6,
             settlement_error = NULL,
             settled_at = $7
         WHERE id = $8`,
        [
          input.outcome,
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          effectivePayoutGhs.toFixed(2),
          profitGhs.toFixed(2),
          isVoidOrCancel ? input.reason : null,
          settledAtIso,
          input.bet.id,
        ]
      );

      await client.query('UPDATE accepted_bets SET status = $1 WHERE bet_id = $2', [
        input.outcome,
        input.bet.id,
      ]);

      await client.query('DELETE FROM bet_selections WHERE bet_id = $1', [input.bet.id]);
      for (const s of input.bet.selections) {
        await client.query(
          `INSERT INTO bet_selections (
            bet_id, fixture_id, match_label, home_team, away_team,
            home_team_logo, away_team_logo, league_name, kickoff_at,
            market_key, market_label, selection_key, selection_label,
            odds_taken, odds_source, status, void_reason, final_score, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
          [
            input.bet.id,
            s.fixtureId,
            s.matchLabel,
            s.homeTeam ?? null,
            s.awayTeam ?? null,
            s.homeTeamLogo ?? null,
            s.awayTeamLogo ?? null,
            s.leagueName,
            s.kickoffAt ?? null,
            s.marketKey,
            s.marketLabel,
            s.selectionKey,
            s.selectionLabel,
            Number(s.oddsTaken).toFixed(2),
            s.oddsSource,
            s.status,
            s.voidReason ?? null,
            s.finalScore ?? null,
            s.settledAt ?? settledAtIso,
          ]
        );
      }

      if (input.historyEntry) {
        await client.query(
          `INSERT INTO bet_history (
            id, bet_id, user_id, reference, booking_code, bet_type, mode, outcome,
            stake_ghs, combined_odds, final_return_ghs, profit_ghs, void_reason,
            selections_snapshot, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)
          ON CONFLICT (id) DO UPDATE SET
            outcome = EXCLUDED.outcome,
            final_return_ghs = EXCLUDED.final_return_ghs,
            profit_ghs = EXCLUDED.profit_ghs,
            void_reason = EXCLUDED.void_reason,
            selections_snapshot = EXCLUDED.selections_snapshot,
            settled_at = EXCLUDED.settled_at`,
          [
            input.historyEntry.id,
            input.historyEntry.betId,
            input.historyEntry.userId,
            input.historyEntry.reference,
            input.historyEntry.bookingCode ?? null,
            input.historyEntry.betType,
            input.historyEntry.mode,
            input.historyEntry.outcome,
            Number(input.historyEntry.stakeGhs).toFixed(2),
            String(input.historyEntry.combinedOdds),
            Number(input.historyEntry.finalReturnGhs).toFixed(2),
            profitGhs.toFixed(2),
            input.historyEntry.voidReason ?? null,
            JSON.stringify(toSafeJsonb(input.historyEntry.selections)),
            new Date(input.historyEntry.settledAt),
          ]
        );
      }

      await client.query('COMMIT');
      return {
        alreadySettled: false,
        currentStatus: input.outcome,
        creditedGhs,
        wallet: mapPgWalletRow(updatedWalletRow),
        tx: insertedTxRow ? mapPgTxRow(insertedTxRow) : null,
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
  });
}

// ============================================================================
// 3. ATOMIC CASHOUT TRANSACTION
// ============================================================================

export interface AtomicCashoutInput {
  bet: BetRecord;
  userEmail: string;
  cashoutTx: CashoutTransactionRecord;
  cashoutRequest: CashoutRequestRecord;
  historyEntry?: BetHistoryRecord | null;
  txId: string;
  txReference: string;
  description: string;
  metadata: Record<string, unknown>;
}

export interface AtomicCashoutResult {
  alreadySettled: boolean;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}

export async function cashoutSqlBetAtomically(
  input: AtomicCashoutInput
): Promise<AtomicCashoutResult> {
  if (!isDatabaseConfigured()) {
    return { alreadySettled: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const betRes = await client.query('SELECT * FROM bets WHERE id = $1 FOR UPDATE', [
        input.bet.id,
      ]);
      const lockedBet = betRes.rows[0];
      if (!lockedBet || String(lockedBet.status) !== 'PENDING') {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.bet.userId,
        ]);
        await client.query('COMMIT');
        return {
          alreadySettled: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null,
        };
      }

      const dupCo = await client.query(
        'SELECT id FROM cashout_transactions WHERE bet_id = $1 OR idempotency_key = $2 LIMIT 1',
        [input.bet.id, input.cashoutTx.idempotencyKey]
      );
      if (dupCo.rows[0]) {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.bet.userId,
        ]);
        await client.query('COMMIT');
        return {
          alreadySettled: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null,
        };
      }

      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.bet.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.bet.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const totalWinningsPesewas = toPesewas(Number(wRow.total_winnings ?? 0));
      const amountPesewas = Math.max(0, Math.round(input.cashoutTx.amountPesewas));
      const afterPesewas = beforePesewas + amountPesewas;
      const amountGhs = fromPesewas(amountPesewas);
      const now = new Date();
      const settledAtIso = input.bet.settledAt ?? now.toISOString();

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_winnings = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(totalWinningsPesewas + amountPesewas).toFixed(2),
          now,
          input.bet.userId,
        ]
      );

      const idemKey = `cashout:${input.bet.id}`;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          idemKey,
          input.bet.userId,
          input.userEmail,
          'BET_CASHOUT',
          'COMPLETED',
          'CREDIT',
          input.bet.id,
          null,
          'HOUSE_PAYOUT_POOL',
          `USER_WALLET:${input.bet.userId}`,
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          input.description,
          JSON.stringify(toSafeJsonb(input.metadata)),
          now,
        ]
      );

      await client.query(
        `INSERT INTO cashout_transactions (
          id, offer_id, bet_id, user_id, idempotency_key, amount_pesewas, amount_ghs,
          max_quote_pesewas, is_partial, wallet_tx_id, status, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          input.cashoutTx.id,
          input.cashoutTx.offerId,
          input.bet.id,
          input.bet.userId,
          input.cashoutTx.idempotencyKey,
          amountPesewas,
          amountGhs.toFixed(2),
          input.cashoutTx.maxQuotePesewas,
          input.cashoutTx.isPartial,
          input.txId,
          'COMPLETED',
          now,
        ]
      );

      await client.query(
        `INSERT INTO cashout_requests (
          id, bet_id, user_id, idempotency_key, requested_amount_ghs,
          provider_quote_ghs, status, provider_note, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          input.cashoutRequest.id,
          input.bet.id,
          input.bet.userId,
          input.cashoutRequest.idempotencyKey,
          amountGhs.toFixed(2),
          input.cashoutRequest.providerQuoteGhs !== null
            ? Number(input.cashoutRequest.providerQuoteGhs).toFixed(2)
            : null,
          'COMPLETED',
          input.cashoutRequest.providerNote,
          now,
        ]
      );

      await client.query(
        `UPDATE bets
         SET status = 'CASHED_OUT',
             cashed_out_amount_ghs = $1,
             actual_payout_ghs = $1,
             profit_ghs = $2,
             is_partial_cashout = $3,
             settled_at = $4
         WHERE id = $5`,
        [
          amountGhs.toFixed(2),
          Number(input.bet.profitGhs ?? 0).toFixed(2),
          Boolean(input.bet.isPartialCashout),
          settledAtIso,
          input.bet.id,
        ]
      );

      await client.query('UPDATE accepted_bets SET status = $1 WHERE bet_id = $2', [
        'CASHED_OUT',
        input.bet.id,
      ]);

      if (input.historyEntry) {
        await client.query(
          `INSERT INTO bet_history (
            id, bet_id, user_id, reference, booking_code, bet_type, mode, outcome,
            stake_ghs, combined_odds, final_return_ghs, profit_ghs, void_reason,
            selections_snapshot, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)
          ON CONFLICT (id) DO NOTHING`,
          [
            input.historyEntry.id,
            input.historyEntry.betId,
            input.historyEntry.userId,
            input.historyEntry.reference,
            input.historyEntry.bookingCode ?? null,
            input.historyEntry.betType,
            input.historyEntry.mode,
            'CASHED_OUT',
            Number(input.historyEntry.stakeGhs).toFixed(2),
            String(input.historyEntry.combinedOdds),
            amountGhs.toFixed(2),
            Number(input.bet.profitGhs ?? 0).toFixed(2),
            null,
            JSON.stringify(toSafeJsonb(input.historyEntry.selections)),
            new Date(input.historyEntry.settledAt),
          ]
        );
      }

      await client.query('COMMIT');
      return {
        alreadySettled: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0]),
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
  });
}

// ============================================================================
// 4. MAIN ADMIN CONTROLLED WALLET ADJUSTMENT (CLEAR / ADD / DEDUCT / SET / PROMO / REVERSAL)
// ============================================================================

export type AdminWalletAction =
  | 'CLEAR'
  | 'ADD'
  | 'DEDUCT'
  | 'SET'
  | 'PROMOTIONAL_CREDIT'
  | 'REVERSAL';

export interface AtomicAdminWalletAdjustInput {
  action: AdminWalletAction;
  targetUserId: string;
  targetEmail: string;
  targetRole: string;
  targetName: string;
  targetAccountId: string;
  amountGhs?: number;
  targetBalanceGhs?: number;
  reversalDirection?: 'CREDIT' | 'DEBIT';
  reason: string;
  adminUserId: string;
  adminEmail: string;
  adminName: string;
  relatedBetId?: string | null;
  idempotencyKey: string;
  txId: string;
  txReference: string;
}

export interface AtomicAdminWalletAdjustResult {
  ok: boolean;
  duplicate: boolean;
  code?: 'INSUFFICIENT_BALANCE' | 'NEGATIVE_BALANCE' | 'ALREADY_ZERO' | 'NO_CHANGE' | 'INVALID_AMOUNT';
  error?: string;
  previousBalanceGhs: number;
  newBalanceGhs: number;
  deltaGhs: number;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}

export async function adjustSqlWalletAtomically(
  input: AtomicAdminWalletAdjustInput
): Promise<AtomicAdminWalletAdjustResult> {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      duplicate: false,
      code: 'INVALID_AMOUNT',
      error: 'Database is not configured.',
      previousBalanceGhs: 0,
      newBalanceGhs: 0,
      deltaGhs: 0,
      wallet: null,
      tx: null,
    };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Idempotency check
      const existingTxRes = await client.query(
        'SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1',
        [input.idempotencyKey]
      );
      if (existingTxRes.rows[0]) {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.targetUserId,
        ]);
        await client.query('COMMIT');
        const tx = mapPgTxRow(existingTxRes.rows[0]);
        return {
          ok: true,
          duplicate: true,
          previousBalanceGhs: tx.balanceBeforeGhs,
          newBalanceGhs: tx.balanceAfterGhs,
          deltaGhs: Number((tx.balanceAfterGhs - tx.balanceBeforeGhs).toFixed(2)),
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx,
        };
      }

      // Lock target wallet row FOR UPDATE
      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.targetUserId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.targetUserId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      let afterPesewas = beforePesewas;
      let txType: LedgerTxType = 'ADMIN_ADJUSTMENT';
      let direction: 'CREDIT' | 'DEBIT' = 'CREDIT';
      let amountPesewas = 0;
      let description = '';

      if (input.action === 'CLEAR') {
        if (beforePesewas <= 0) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'ALREADY_ZERO',
            error: `Account ${input.targetEmail} already has an available balance of GH₵0.00.`,
            previousBalanceGhs: 0,
            newBalanceGhs: 0,
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        amountPesewas = beforePesewas;
        afterPesewas = 0;
        direction = 'DEBIT';
        txType = 'ADMIN_ADJUSTMENT';
        description = `Admin balance clear to GH₵0.00 · ${input.reason}`;
      } else if (input.action === 'ADD' || input.action === 'PROMOTIONAL_CREDIT') {
        amountPesewas = toPesewas(Number(input.amountGhs ?? 0));
        if (amountPesewas <= 0) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'INVALID_AMOUNT',
            error: 'Credit amount must be greater than GH₵0.00.',
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        afterPesewas = beforePesewas + amountPesewas;
        direction = 'CREDIT';
        txType = input.action === 'PROMOTIONAL_CREDIT' ? 'PROMOTIONAL_CREDIT' : 'ADMIN_ADJUSTMENT';
        description =
          input.action === 'PROMOTIONAL_CREDIT'
            ? `Promotional credit · ${input.reason}`
            : `Admin balance credit · ${input.reason}`;
      } else if (input.action === 'DEDUCT') {
        amountPesewas = toPesewas(Number(input.amountGhs ?? 0));
        if (amountPesewas <= 0) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'INVALID_AMOUNT',
            error: 'Deduction amount must be greater than GH₵0.00.',
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        if (beforePesewas < amountPesewas) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'INSUFFICIENT_BALANCE',
            error: `Cannot deduct GH₵${fromPesewas(amountPesewas).toFixed(2)} — account only has GH₵${fromPesewas(beforePesewas).toFixed(2)} available.`,
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        afterPesewas = beforePesewas - amountPesewas;
        direction = 'DEBIT';
        txType = 'ADMIN_ADJUSTMENT';
        description = `Admin balance deduction · ${input.reason}`;
      } else if (input.action === 'SET') {
        const rawTarget = Number(input.targetBalanceGhs);
        if (!Number.isFinite(rawTarget) || rawTarget < 0) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'NEGATIVE_BALANCE',
            error: 'Target wallet balance cannot be negative.',
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        const targetPesewas = toPesewas(rawTarget);
        if (targetPesewas === beforePesewas) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'NO_CHANGE',
            error: `Account balance is already GH₵${fromPesewas(beforePesewas).toFixed(2)}.`,
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        const diffPesewas = targetPesewas - beforePesewas;
        amountPesewas = Math.abs(diffPesewas);
        afterPesewas = targetPesewas;
        direction = diffPesewas > 0 ? 'CREDIT' : 'DEBIT';
        txType = 'ADMIN_ADJUSTMENT';
        description = `Admin set balance (GH₵${fromPesewas(beforePesewas).toFixed(2)} -> GH₵${fromPesewas(targetPesewas).toFixed(2)}) · ${input.reason}`;
      } else {
        // REVERSAL
        amountPesewas = toPesewas(Number(input.amountGhs ?? 0));
        if (amountPesewas <= 0) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'INVALID_AMOUNT',
            error: 'Reversal amount must be greater than GH₵0.00.',
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        direction = input.reversalDirection === 'DEBIT' ? 'DEBIT' : 'CREDIT';
        if (direction === 'DEBIT' && beforePesewas < amountPesewas) {
          await client.query('ROLLBACK');
          return {
            ok: false,
            duplicate: false,
            code: 'INSUFFICIENT_BALANCE',
            error: `Cannot reverse-debit GH₵${fromPesewas(amountPesewas).toFixed(2)} — account only has GH₵${fromPesewas(beforePesewas).toFixed(2)} available.`,
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null,
          };
        }
        afterPesewas =
          direction === 'CREDIT' ? beforePesewas + amountPesewas : beforePesewas - amountPesewas;
        txType = 'REVERSAL';
        description = `Admin financial reversal (${direction}) · ${input.reason}`;
      }

      const now = new Date();
      const beforeGhs = fromPesewas(beforePesewas);
      const afterGhs = fromPesewas(afterPesewas);
      const amountGhs = fromPesewas(amountPesewas);
      const debitAccount =
        direction === 'CREDIT'
          ? `ADMIN_TREASURY:${input.adminUserId}`
          : `USER_WALLET:${input.targetUserId}`;
      const creditAccount =
        direction === 'CREDIT'
          ? `USER_WALLET:${input.targetUserId}`
          : `ADMIN_TREASURY:${input.adminUserId}`;

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             updated_at = $2
         WHERE user_id = $3
         RETURNING *`,
        [afterGhs.toFixed(2), now, input.targetUserId]
      );

      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.targetUserId,
          input.targetEmail,
          txType,
          'COMPLETED',
          direction,
          input.relatedBetId ?? null,
          input.adminUserId,
          debitAccount,
          creditAccount,
          amountGhs.toFixed(2),
          beforeGhs.toFixed(2),
          afterGhs.toFixed(2),
          description,
          JSON.stringify(
            toSafeJsonb({
              action: input.action,
              direction,
              reason: input.reason,
              note: input.reason,
              creditedByUserId: input.adminUserId,
              creditedByEmail: input.adminEmail,
              creditedByName: input.adminName,
              adminId: input.adminUserId,
              adminEmail: input.adminEmail,
              targetUserId: input.targetUserId,
              targetEmail: input.targetEmail,
              targetName: input.targetName,
              targetAccountId: input.targetAccountId,
              targetRole: input.targetRole,
              selfCredit: input.targetUserId === input.adminUserId,
            })
          ),
          now,
        ]
      );

      await client.query(
        `INSERT INTO wallet_transactions (
          id, user_id, bet_id, reference, idempotency_key, tx_type,
          amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
          description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          `wtx_${input.txId}`,
          input.targetUserId,
          input.relatedBetId ?? null,
          input.txReference,
          input.idempotencyKey,
          txType,
          direction === 'CREDIT' ? amountPesewas : -amountPesewas,
          amountGhs.toFixed(2),
          beforePesewas,
          afterPesewas,
          description,
          JSON.stringify(toSafeJsonb({ action: input.action, reason: input.reason, adminEmail: input.adminEmail })),
          now,
        ]
      );

      await client.query('COMMIT');
      return {
        ok: true,
        duplicate: false,
        previousBalanceGhs: beforeGhs,
        newBalanceGhs: afterGhs,
        deltaGhs: fromPesewas(afterPesewas - beforePesewas),
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0]),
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
  });
}

// ============================================================================
// 5. ATOMIC WITHDRAWAL HOLD + ADMIN DECISION
// ============================================================================

export async function createSqlWithdrawalHoldAtomically(input: {
  withdrawal: WithdrawalRecord;
  userEmail: string;
  idempotencyKey: string;
  txId: string;
  txReference: string;
}): Promise<{
  ok: boolean;
  duplicate: boolean;
  code?: 'INSUFFICIENT_BALANCE';
  error?: string;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}> {
  if (!isDatabaseConfigured()) {
    return { ok: true, duplicate: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingTx = await client.query(
        'SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1',
        [input.idempotencyKey]
      );
      if (existingTx.rows[0]) {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.withdrawal.userId,
        ]);
        await client.query('COMMIT');
        return {
          ok: true,
          duplicate: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: mapPgTxRow(existingTx.rows[0]),
        };
      }

      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.withdrawal.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.withdrawal.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const pendingPesewas = toPesewas(Number(wRow.pending_balance ?? 0));
      const amountPesewas = toPesewas(input.withdrawal.amountGhs);

      if (amountPesewas <= 0 || beforePesewas < amountPesewas) {
        await client.query('ROLLBACK');
        return {
          ok: false,
          duplicate: false,
          code: 'INSUFFICIENT_BALANCE',
          error: `Insufficient available balance (GH₵${fromPesewas(beforePesewas).toFixed(2)} available).`,
          wallet: mapPgWalletRow(wRow),
          tx: null,
        };
      }

      const afterPesewas = beforePesewas - amountPesewas;
      const newPendingPesewas = pendingPesewas + amountPesewas;
      const now = new Date();
      const amountGhs = fromPesewas(amountPesewas);

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             pending_balance = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(newPendingPesewas).toFixed(2),
          now,
          input.withdrawal.userId,
        ]
      );

      await client.query(
        `INSERT INTO withdrawals (
          id, reference, user_id, provider_code, amount_ghs, account_details,
          status, reviewed_by, review_note, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          input.withdrawal.id,
          input.withdrawal.reference,
          input.withdrawal.userId,
          input.withdrawal.providerCode,
          amountGhs.toFixed(2),
          input.withdrawal.accountDetails,
          'PENDING_REVIEW',
          null,
          null,
          null,
          new Date(input.withdrawal.createdAt),
        ]
      );

      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.withdrawal.userId,
          input.userEmail,
          'WITHDRAWAL_HOLD',
          'PENDING',
          'DEBIT',
          null,
          null,
          `USER_WALLET:${input.withdrawal.userId}`,
          'WITHDRAWAL_ESCROW',
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          `Withdrawal hold pending review · ${input.withdrawal.reference}`,
          JSON.stringify(
            toSafeJsonb({
              withdrawalId: input.withdrawal.id,
              withdrawalReference: input.withdrawal.reference,
              providerCode: input.withdrawal.providerCode,
            })
          ),
          now,
        ]
      );

      await client.query('COMMIT');
      return {
        ok: true,
        duplicate: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0]),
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
  });
}

export async function createSqlAdminInstantWithdrawalAtomically(input: {
  withdrawal: WithdrawalRecord;
  userEmail: string;
  idempotencyKey: string;
  txId: string;
  txReference: string;
}): Promise<{
  ok: boolean;
  duplicate: boolean;
  code?: 'INSUFFICIENT_BALANCE';
  error?: string;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}> {
  if (!isDatabaseConfigured()) {
    return { ok: true, duplicate: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingTx = await client.query(
        'SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1',
        [input.idempotencyKey]
      );
      if (existingTx.rows[0]) {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.withdrawal.userId,
        ]);
        await client.query('COMMIT');
        return {
          ok: true,
          duplicate: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: mapPgTxRow(existingTx.rows[0]),
        };
      }

      await client.query(
        'INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [input.withdrawal.userId, 'GHS']
      );
      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.withdrawal.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const totalWithdrawalsPesewas = toPesewas(Number(wRow.total_withdrawals ?? 0));
      const amountPesewas = toPesewas(input.withdrawal.amountGhs);

      if (amountPesewas <= 0 || beforePesewas < amountPesewas) {
        await client.query('ROLLBACK');
        return {
          ok: false,
          duplicate: false,
          code: 'INSUFFICIENT_BALANCE',
          error: `Insufficient available balance (GH₵${fromPesewas(beforePesewas).toFixed(2)} available).`,
          wallet: mapPgWalletRow(wRow),
          tx: null,
        };
      }

      const afterPesewas = beforePesewas - amountPesewas;
      const newTotalWithdrawalsPesewas = totalWithdrawalsPesewas + amountPesewas;
      const now = new Date();
      const amountGhs = fromPesewas(amountPesewas);

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_withdrawals = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(newTotalWithdrawalsPesewas).toFixed(2),
          now,
          input.withdrawal.userId,
        ]
      );

      await client.query(
        `INSERT INTO withdrawals (
          id, reference, user_id, provider_code, amount_ghs, account_details,
          status, reviewed_by, review_note, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          input.withdrawal.id,
          input.withdrawal.reference,
          input.withdrawal.userId,
          input.withdrawal.providerCode,
          amountGhs.toFixed(2),
          input.withdrawal.accountDetails,
          'PAID',
          input.withdrawal.reviewedBy ?? input.userEmail,
          input.withdrawal.reviewNote ?? 'Instant Admin Withdrawal',
          input.withdrawal.reviewedAt ? new Date(input.withdrawal.reviewedAt) : now,
          new Date(input.withdrawal.createdAt),
        ]
      );

      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.withdrawal.userId,
          input.userEmail,
          'WITHDRAWAL_PAID',
          'COMPLETED',
          'DEBIT',
          null,
          input.withdrawal.userId,
          `USER_WALLET:${input.withdrawal.userId}`,
          `EXTERNAL_PAYOUT:${input.withdrawal.providerCode}`,
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          `Instant admin withdrawal completed · ${input.withdrawal.reference}`,
          JSON.stringify(
            toSafeJsonb({
              withdrawalId: input.withdrawal.id,
              withdrawalReference: input.withdrawal.reference,
              providerCode: input.withdrawal.providerCode,
              instantAdminWithdrawal: true,
            })
          ),
          now,
        ]
      );

      await client.query('COMMIT');
      return {
        ok: true,
        duplicate: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0]),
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
  });
}

export async function decideSqlWithdrawalAtomically(input: {
  withdrawal: WithdrawalRecord;
  decision: 'APPROVE' | 'REJECT';
  userEmail: string;
  adminId: string;
  adminEmail: string;
  note: string | null;
  txId: string;
  txReference: string;
}): Promise<{
  alreadyReviewed: boolean;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}> {
  if (!isDatabaseConfigured()) {
    return { alreadyReviewed: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();

  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const wdRes = await client.query('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', [
        input.withdrawal.id,
      ]);
      const wdRow = wdRes.rows[0];
      if (!wdRow || String(wdRow.status) !== 'PENDING_REVIEW') {
        const wRes = await client.query('SELECT * FROM wallets WHERE user_id = $1 LIMIT 1', [
          input.withdrawal.userId,
        ]);
        await client.query('COMMIT');
        return {
          alreadyReviewed: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null,
        };
      }

      const walletRes = await client.query(
        'SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE',
        [input.withdrawal.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const pendingPesewas = toPesewas(Number(wRow.pending_balance ?? 0));
      const totalWithdrawalsPesewas = toPesewas(Number(wRow.total_withdrawals ?? 0));
      const amountPesewas = toPesewas(Number(wdRow.amount_ghs ?? input.withdrawal.amountGhs));
      const amountGhs = fromPesewas(amountPesewas);
      const now = new Date();
      const reviewedAtIso = now.toISOString();

      let afterPesewas = beforePesewas;
      const newPendingPesewas = Math.max(0, pendingPesewas - amountPesewas);
      let newTotalWithdrawalsPesewas = totalWithdrawalsPesewas;
      let txType: LedgerTxType = 'WITHDRAWAL_PAID';
      let direction: 'CREDIT' | 'DEBIT' | 'NEUTRAL' = 'NEUTRAL';
      let description = '';

      if (input.decision === 'APPROVE') {
        newTotalWithdrawalsPesewas = totalWithdrawalsPesewas + amountPesewas;
        txType = 'WITHDRAWAL_PAID';
        direction = 'DEBIT';
        description = `Approved payout · ${input.withdrawal.reference}`;
      } else {
        afterPesewas = beforePesewas + amountPesewas;
        txType = 'WITHDRAWAL_RELEASE';
        direction = 'CREDIT';
        description = `Rejected withdrawal funds returned · ${input.withdrawal.reference}`;
      }

      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             pending_balance = $2,
             total_withdrawals = $3,
             updated_at = $4
         WHERE user_id = $5
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(newPendingPesewas).toFixed(2),
          fromPesewas(newTotalWithdrawalsPesewas).toFixed(2),
          now,
          input.withdrawal.userId,
        ]
      );

      await client.query(
        `UPDATE withdrawals
         SET status = $1,
             reviewed_by = $2,
             review_note = $3,
             reviewed_at = $4
         WHERE id = $5`,
        [
          input.decision === 'APPROVE' ? 'PAID' : 'REJECTED',
          input.adminEmail,
          input.note,
          reviewedAtIso,
          input.withdrawal.id,
        ]
      );

      const idemKey =
        input.decision === 'APPROVE'
          ? `wd-paid:${input.withdrawal.id}`
          : `wd-release:${input.withdrawal.id}`;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          idemKey,
          input.withdrawal.userId,
          input.userEmail,
          txType,
          'COMPLETED',
          direction,
          null,
          input.adminId,
          'WITHDRAWAL_ESCROW',
          input.decision === 'APPROVE'
            ? `PAYOUT_SETTLEMENT:${input.withdrawal.providerCode}`
            : `USER_WALLET:${input.withdrawal.userId}`,
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          description,
          JSON.stringify(
            toSafeJsonb({
              withdrawalId: input.withdrawal.id,
              decision: input.decision,
              note: input.note,
              adminEmail: input.adminEmail,
            })
          ),
          now,
        ]
      );

      await client.query('COMMIT');
      return {
        alreadyReviewed: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0]),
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
  });
}

// ============================================================================
// 6. SECURITY ALERTS PERSISTENCE & RECONCILIATION QUERIES
// ============================================================================

export async function insertSqlSecurityAlert(
  alert: FinancialSecurityAlertRecord
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await ensureAuthTablesExist();
  const pool = createPool();
  await pool.query(
    `INSERT INTO financial_security_alerts (
      id, alert_type, severity, user_id, user_email, actor_user_id, actor_email,
      related_entity_id, title, details, metadata, status, resolved_by, resolved_at, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15)
    ON CONFLICT (id) DO NOTHING`,
    [
      alert.id,
      alert.alertType,
      alert.severity,
      alert.userId,
      alert.userEmail,
      alert.actorUserId,
      alert.actorEmail,
      alert.relatedEntityId,
      alert.title,
      alert.details,
      JSON.stringify(toSafeJsonb(alert.metadata)),
      alert.status,
      alert.resolvedBy,
      alert.resolvedAt,
      new Date(alert.createdAt),
    ]
  );
}

export async function loadSqlSecurityAlerts(limit = 200): Promise<FinancialSecurityAlertRecord[]> {
  if (!isDatabaseConfigured()) return [];
  await ensureAuthTablesExist();
  const pool = createPool();
  const res = await pool.query(
    'SELECT * FROM financial_security_alerts ORDER BY created_at DESC LIMIT $1',
    [Math.max(1, Math.min(500, limit))]
  );
  return res.rows.map((r) => mapPgAlertRow(r));
}

export async function resolveSqlSecurityAlert(
  alertId: string,
  resolvedBy: string
): Promise<FinancialSecurityAlertRecord | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthTablesExist();
  const pool = createPool();
  const nowIso = new Date().toISOString();
  const res = await pool.query(
    `UPDATE financial_security_alerts
     SET status = 'RESOLVED',
         resolved_by = $1,
         resolved_at = $2
     WHERE id = $3
     RETURNING *`,
    [resolvedBy, nowIso, alertId]
  );
  return res.rows[0] ? mapPgAlertRow(res.rows[0]) : null;
}

export interface SqlReconciliationSummary {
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

export async function loadSqlFinancialReconciliation(): Promise<SqlReconciliationSummary | null> {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthTablesExist();
  const pool = createPool();

  const [walletAgg, txAgg, depAgg, wdAgg, alertAgg, unrecAgg] = await Promise.all([
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN u.role = 'USER' THEN w.available_balance ELSE 0 END), 0) AS user_liabilities,
        COALESCE(SUM(CASE WHEN u.role = 'SUB_ADMIN' THEN w.available_balance ELSE 0 END), 0) AS subadmin_liabilities,
        COALESCE(SUM(CASE WHEN u.role = 'ADMIN' THEN w.available_balance ELSE 0 END), 0) AS admin_balances,
        COALESCE(SUM(w.pending_balance), 0) AS total_pending
      FROM wallets w
      JOIN users u ON u.id = w.user_id
    `),
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'DEPOSIT' THEN amount_ghs ELSE 0 END), 0) AS deposits,
        COALESCE(SUM(CASE WHEN type = 'WITHDRAWAL_PAID' THEN amount_ghs ELSE 0 END), 0) AS withdrawals,
        COALESCE(SUM(CASE WHEN type = 'BET_STAKE' THEN amount_ghs ELSE 0 END), 0) AS stakes,
        COALESCE(SUM(CASE WHEN type = 'BET_WIN' THEN amount_ghs ELSE 0 END), 0) AS winnings,
        COALESCE(SUM(CASE WHEN type = 'BET_CASHOUT' THEN amount_ghs ELSE 0 END), 0) AS cashouts,
        COALESCE(SUM(CASE WHEN type = 'BET_REFUND' THEN amount_ghs ELSE 0 END), 0) AS void_refunds,
        COALESCE(SUM(CASE WHEN type = 'ADMIN_ADJUSTMENT' AND direction = 'CREDIT' THEN amount_ghs ELSE 0 END), 0) AS adj_credit,
        COALESCE(SUM(CASE WHEN type = 'ADMIN_ADJUSTMENT' AND direction = 'DEBIT' THEN amount_ghs ELSE 0 END), 0) AS adj_debit,
        COALESCE(SUM(CASE WHEN type = 'PROMOTIONAL_CREDIT' THEN amount_ghs ELSE 0 END), 0) AS promo_credits,
        COALESCE(SUM(CASE WHEN type = 'REVERSAL' THEN amount_ghs ELSE 0 END), 0) AS reversals
      FROM transactions
    `),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('INITIATED', 'PENDING')) AS pending_dep_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status IN ('INITIATED', 'PENDING')), 0) AS pending_dep_ghs,
        COUNT(*) FILTER (WHERE status = 'FAILED') AS failed_dep_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status = 'FAILED'), 0) AS failed_dep_ghs
      FROM deposits
    `),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('PENDING_REVIEW', 'APPROVED')) AS pending_wd_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status IN ('PENDING_REVIEW', 'APPROVED')), 0) AS pending_wd_ghs,
        COUNT(*) FILTER (WHERE status = 'REJECTED') AS rejected_wd_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status = 'REJECTED'), 0) AS rejected_wd_ghs
      FROM withdrawals
    `),
    pool.query(`
      SELECT COUNT(*) AS open_alerts FROM financial_security_alerts WHERE status = 'OPEN'
    `),
    pool.query(`
      SELECT
        COUNT(*) AS unrec_count,
        COALESCE(SUM(d.amount_ghs), 0) AS unrec_ghs
      FROM deposits d
      WHERE d.status = 'VERIFIED'
        AND NOT EXISTS (
          SELECT 1 FROM transactions t
          WHERE t.type = 'DEPOSIT'
            AND (t.metadata->>'depositId' = d.id OR t.metadata->>'reference' = d.reference OR t.description LIKE '%' || d.reference || '%')
        )
    `),
  ]);

  const w = walletAgg.rows[0] ?? {};
  const t = txAgg.rows[0] ?? {};
  const d = depAgg.rows[0] ?? {};
  const wd = wdAgg.rows[0] ?? {};
  const al = alertAgg.rows[0] ?? {};
  const un = unrecAgg.rows[0] ?? {};

  const adjCredit = Number(t.adj_credit ?? 0);
  const adjDebit = Number(t.adj_debit ?? 0);

  return {
    totalUserWalletLiabilitiesGhs: Number(w.user_liabilities ?? 0),
    totalSubAdminWalletLiabilitiesGhs: Number(w.subadmin_liabilities ?? 0),
    totalAdminWalletBalancesGhs: Number(w.admin_balances ?? 0),
    totalPendingEscrowGhs: Number(w.total_pending ?? 0),
    totalDepositsGhs: Number(t.deposits ?? 0),
    totalWithdrawalsGhs: Number(t.withdrawals ?? 0),
    totalStakesGhs: Number(t.stakes ?? 0),
    totalWinningPayoutsGhs: Number(t.winnings ?? 0),
    totalCashoutPayoutsGhs: Number(t.cashouts ?? 0),
    totalVoidRefundsGhs: Number(t.void_refunds ?? 0),
    totalAdminAdjustmentsCreditGhs: adjCredit,
    totalAdminAdjustmentsDebitGhs: adjDebit,
    totalAdminAdjustmentsNetGhs: Number((adjCredit - adjDebit).toFixed(2)),
    totalPromotionalCreditsGhs: Number(t.promo_credits ?? 0),
    totalReversalsGhs: Number(t.reversals ?? 0),
    pendingTransactionsCount: Number(d.pending_dep_count ?? 0) + Number(wd.pending_wd_count ?? 0),
    pendingTransactionsGhs: Number(
      (Number(d.pending_dep_ghs ?? 0) + Number(wd.pending_wd_ghs ?? 0)).toFixed(2)
    ),
    failedTransactionsCount: Number(d.failed_dep_count ?? 0) + Number(wd.rejected_wd_count ?? 0),
    failedTransactionsGhs: Number(
      (Number(d.failed_dep_ghs ?? 0) + Number(wd.rejected_wd_ghs ?? 0)).toFixed(2)
    ),
    unreconciledTransactionsCount: Number(un.unrec_count ?? 0),
    unreconciledTransactionsGhs: Number(un.unrec_ghs ?? 0),
    openSecurityAlertsCount: Number(al.open_alerts ?? 0),
  };
}
