import { Pool, PoolClient } from 'pg';
import { getDatabase } from '../connection';
import { logger } from '../../utils/logger';

export abstract class BaseRepository {
  protected async getDb(): Promise<Pool> {
    return getDatabase();
  }

  protected async withClient<T>(
    callback: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const db = await this.getDb();
    const client = await db.connect();
    
    try {
      return await callback(client);
    } finally {
      client.release();
    }
  }

  protected async withTransaction<T>(
    callback: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const db = await this.getDb();
    const client = await db.connect();
    
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Transaction rolled back:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  protected mapRowToDate(row: any, field: string): Date | null {
    return row[field] ? new Date(row[field]) : null;
  }

  protected mapRowToOptionalString(row: any, field: string): string | null {
    return row[field] || null;
  }

  protected mapRowToOptionalNumber(row: any, field: string): number | null {
    return row[field] !== null && row[field] !== undefined ? Number(row[field]) : null;
  }
}