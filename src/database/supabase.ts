import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Pool, PoolClient } from 'pg';
import { config } from '../config';
import { logger } from '../utils/logger';

let supabaseClient: SupabaseClient | null = null;
let pgPool: Pool | null = null;

/**
 * Initialize Supabase client for real-time features and auth
 */
export function initializeSupabase(): SupabaseClient {
  if (supabaseClient) {
    return supabaseClient;
  }

  if (!config.database.supabaseUrl || !config.database.supabaseAnonKey) {
    throw new Error('Supabase URL and Anon Key are required when USE_SUPABASE=true');
  }

  supabaseClient = createClient(
    config.database.supabaseUrl,
    config.database.supabaseAnonKey,
    {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    }
  );

  logger.info('Supabase client initialized');
  return supabaseClient;
}

/**
 * Get Supabase client instance
 */
export function getSupabaseClient(): SupabaseClient {
  if (!supabaseClient) {
    return initializeSupabase();
  }
  return supabaseClient;
}

/**
 * Initialize PostgreSQL connection pool for direct database operations
 * This is needed for complex queries and transactions that Supabase client doesn't handle well
 */
export async function initializeSupabasePostgres(): Promise<Pool> {
  if (pgPool) {
    return pgPool;
  }

  const databaseUrl = config.database.url || config.database.supabaseUrl;
  if (!databaseUrl) {
    throw new Error('Database URL is required for Supabase PostgreSQL connection');
  }

  try {
    pgPool = new Pool({
      connectionString: databaseUrl,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      ssl: { rejectUnauthorized: false }, // Always use SSL for Supabase
    });

    // Test the connection
    const client = await pgPool.connect();
    await client.query('SELECT NOW()');
    client.release();

    logger.info('Supabase PostgreSQL connection pool established');
    return pgPool;
  } catch (error) {
    logger.error('Failed to connect to Supabase PostgreSQL:', error);
    throw error;
  }
}

/**
 * Get PostgreSQL pool for direct database operations
 */
export async function getSupabasePostgresPool(): Promise<Pool> {
  if (!pgPool) {
    return await initializeSupabasePostgres();
  }
  return pgPool;
}

/**
 * Execute a transaction with Supabase PostgreSQL
 */
export async function withSupabaseTransaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = await getSupabasePostgresPool();
  const client = await pool.connect();
  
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

/**
 * Close all Supabase connections
 */
export async function closeSupabaseConnections(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
    logger.info('Supabase PostgreSQL connection pool closed');
  }
  
  // Supabase client doesn't need explicit closing
  supabaseClient = null;
}

/**
 * Database types for Supabase integration
 */
export interface Database {
  public: {
    Tables: {
      design_shots: {
        Row: {
          id: string;
          dribbble_id: number;
          title: string;
          description: string | null;
          image_url: string;
          author_name: string;
          author_url: string;
          likes: number;
          views: number;
          comments: number;
          aspect_ratio: '1:1' | '4:5';
          tags: string[];
          created_at: string;
          ingested_at: string;
        };
        Insert: {
          id?: string;
          dribbble_id: number;
          title: string;
          description?: string | null;
          image_url: string;
          author_name: string;
          author_url: string;
          likes: number;
          views: number;
          comments: number;
          aspect_ratio: '1:1' | '4:5';
          tags: string[];
          created_at: string;
          ingested_at?: string;
        };
        Update: {
          id?: string;
          dribbble_id?: number;
          title?: string;
          description?: string | null;
          image_url?: string;
          author_name?: string;
          author_url?: string;
          likes?: number;
          views?: number;
          comments?: number;
          aspect_ratio?: '1:1' | '4:5';
          tags?: string[];
          created_at?: string;
          ingested_at?: string;
        };
      };
      post_items: {
        Row: {
          id: string;
          design_shot_id: string;
          status: string;
          score: number;
          caption: string;
          hashtags: string[];
          local_image_path: string | null;
          scheduled_at: string | null;
          published_at: string | null;
          instagram_post_id: string | null;
          error_message: string | null;
          retry_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          design_shot_id: string;
          status: string;
          score: number;
          caption: string;
          hashtags: string[];
          local_image_path?: string | null;
          scheduled_at?: string | null;
          published_at?: string | null;
          instagram_post_id?: string | null;
          error_message?: string | null;
          retry_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          design_shot_id?: string;
          status?: string;
          score?: number;
          caption?: string;
          hashtags?: string[];
          local_image_path?: string | null;
          scheduled_at?: string | null;
          published_at?: string | null;
          instagram_post_id?: string | null;
          error_message?: string | null;
          retry_count?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      system_settings: {
        Row: {
          key: string;
          value: any;
          updated_at: string;
        };
        Insert: {
          key: string;
          value: any;
          updated_at?: string;
        };
        Update: {
          key?: string;
          value?: any;
          updated_at?: string;
        };
      };
    };
  };
}