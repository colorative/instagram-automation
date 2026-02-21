import { Pool, PoolClient } from 'pg';
import { config } from '../config';
import { logger } from '../utils/logger';
import { 
  initializeSupabasePostgres, 
  getSupabasePostgresPool, 
  withSupabaseTransaction,
  closeSupabaseConnections 
} from './supabase';

let pool: Pool | null = null;

export async function connectDatabase(): Promise<Pool> {
  if (pool) {
    return pool;
  }

  // Use Supabase if configured
  if (config.database.useSupabase) {
    logger.info('Using Supabase PostgreSQL connection');
    return await initializeSupabasePostgres();
  }

  // Use traditional PostgreSQL connection
  try {
    pool = new Pool({
      connectionString: config.database.url,
      host: config.database.host,
      port: config.database.port,
      database: config.database.name,
      user: config.database.user,
      password: config.database.password,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    // Test the connection
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();

    logger.info('PostgreSQL database connection established');
    return pool;
  } catch (error) {
    logger.error('Failed to connect to database:', error);
    throw error;
  }
}

export async function getDatabase(): Promise<Pool> {
  if (config.database.useSupabase) {
    return await getSupabasePostgresPool();
  }

  if (!pool) {
    throw new Error('Database not connected. Call connectDatabase() first.');
  }
  return pool;
}

export async function closeDatabase(): Promise<void> {
  if (config.database.useSupabase) {
    await closeSupabaseConnections();
    return;
  }

  if (pool) {
    await pool.end();
    pool = null;
    logger.info('Database connection closed');
  }
}

export async function withTransaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (config.database.useSupabase) {
    return await withSupabaseTransaction(callback);
  }

  const db = await getDatabase();
  const client = await db.connect();
  
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}