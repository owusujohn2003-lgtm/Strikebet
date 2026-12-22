import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _drizzleDb: NodePgDatabase<typeof schema> | undefined;
}

const DATABASE_URL_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'POSTGRES_URL_NON_POOLING',
  'DATABASE_URL_UNPOOLED',
  'STORAGE_POSTGRES_URL',
  'NEON_DATABASE_URL',
  'SUPABASE_DB_URL',
] as const;

export function getDatabaseConnectionUrl(): string | null {
  for (const key of DATABASE_URL_ENV_KEYS) {
    const val = process.env[key]?.trim();
    if (val) return val;
  }
  return null;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(
    getDatabaseConnectionUrl() ||
      (process.env['SQL_HOST']?.trim() &&
        process.env['SQL_USER']?.trim() &&
        process.env['SQL_PASSWORD']?.trim() &&
        process.env['SQL_DB_NAME']?.trim())
  );
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const databaseUrl = getDatabaseConnectionUrl();
    const isServerless = Boolean(process.env['VERCEL']);
    const commonPoolOptions = {
      max: isServerless ? 3 : 10,
      idleTimeoutMillis: isServerless ? 10000 : 20000,
      connectionTimeoutMillis: isServerless ? 5000 : 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    };

    if (databaseUrl) {
      const isLocal =
        databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1');
      global._postgresPool = new Pool({
        ...commonPoolOptions,
        connectionString: databaseUrl,
        ssl: isLocal ? undefined : { rejectUnauthorized: false },
      });
    } else {
      global._postgresPool = new Pool({
        ...commonPoolOptions,
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
      });
    }

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const msg = String(err?.message ?? '');
      const code = String(err?.code ?? '');
      const isBenignIdleDrop =
        msg.includes('Connection terminated unexpectedly') ||
        msg.includes('Connection terminated') ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';
      if (isBenignIdleDrop) {
        return;
      }
      console.warn('Idle SQL pool client reset:', msg || code || 'unknown');
    });
  }
  return global._postgresPool;
};

export function getDb(): NodePgDatabase<typeof schema> {
  if (!global._drizzleDb) {
    global._drizzleDb = drizzle(createPool(), { schema });
  }
  return global._drizzleDb;
}

export async function checkDatabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  engine: 'postgresql' | 'memory-fallback';
}> {
  if (!isDatabaseConfigured()) {
    return { configured: false, connected: false, engine: 'memory-fallback' };
  }
  try {
    const pool = createPool();
    const timeout = new Promise<never>((_resolve, reject) =>
      setTimeout(() => reject(new Error('DB ping timeout')), 2500)
    );
    await Promise.race([pool.query('SELECT 1'), timeout]);
    return { configured: true, connected: true, engine: 'postgresql' };
  } catch {
    return { configured: true, connected: false, engine: 'postgresql' };
  }
}
