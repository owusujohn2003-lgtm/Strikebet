import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const databaseUrl = process.env['DATABASE_URL']?.trim();
    const commonPoolOptions = {
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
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
        // Cloud SQL / managed Postgres idle or scale-to-zero reset; pg.Pool automatically reconnects on next query.
        return;
      }
      console.warn('Idle SQL pool client reset:', msg || code || 'unknown');
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
