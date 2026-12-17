import oracledb from 'oracledb';
import { env } from '../config/env';

let thickModeInitialized = false;
let pool: oracledb.Pool | null = null;

function ensureOracleMode(): void {
  if (env.oracle.clientLibDir && !thickModeInitialized) {
    oracledb.initOracleClient({ libDir: env.oracle.clientLibDir });
    thickModeInitialized = true;
  }
  oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
}

export function qualifyTable(tableName: string): string {
  const cleanTable = tableName.trim().toUpperCase();
  if (cleanTable.includes('.')) {
    return cleanTable;
  }
  return env.oracle.schema ? `${env.oracle.schema.toUpperCase()}.${cleanTable}` : cleanTable;
}

export async function initOraclePool(): Promise<oracledb.Pool> {
  if (pool) return pool;

  const missing: string[] = [];
  if (!env.oracle.user) {
    missing.push('ORACLE_USER');
  }
  if (!env.oracle.password) {
    missing.push('ORACLE_PASSWORD');
  }
  if (!env.oracle.connectString) {
    missing.push('ORACLE_CONNECT_STRING');
  }

  if (missing.length > 0) {
    throw new Error(
      `Oracle DB credentials are missing in .env: ${missing.join(', ')}.`
    );
  }

  ensureOracleMode();

  pool = await oracledb.createPool({
    user: env.oracle.user,
    password: env.oracle.password,
    connectString: env.oracle.connectString,
    poolMin: 1,
    poolMax: 4,
    poolIncrement: 1,
  });

  return pool;
}

export async function queryRows<T extends Record<string, unknown>>(
  sql: string,
  binds: oracledb.BindParameters = {}
): Promise<T[]> {
  const activePool = await initOraclePool();
  let connection: oracledb.Connection | undefined;

  try {
    connection = await activePool.getConnection();
    const result = await connection.execute<T>(sql, binds, {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
    });
    return result.rows ?? [];
  } finally {
    if (connection) {
      await connection.close();
    }
  }
}

export async function closeOraclePool(): Promise<void> {
  if (pool) {
    const closing = pool;
    pool = null;
    await closing.close(2);
  }
}
