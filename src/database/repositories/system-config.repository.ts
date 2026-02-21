import { PoolClient } from 'pg';
import { BaseRepository } from './base';
import { SystemConfig } from '../../types';
import { ValidationError, NotFoundError } from '../../types';
import { logger } from '../../utils/logger';

export class SystemConfigRepository extends BaseRepository {
  async set(key: string, value: Record<string, unknown>): Promise<SystemConfig> {
    this.validateConfig(key, value);

    return this.withClient(async (client) => {
      const query = `
        INSERT INTO system_settings (key, value)
        VALUES ($1, $2)
        ON CONFLICT (key) 
        DO UPDATE SET value = $2, updated_at = NOW()
        RETURNING *
      `;

      const values = [key, JSON.stringify(value)];

      try {
        const result = await client.query(query, values);
        const row = result.rows[0];
        
        logger.info(`Set system config: ${key}`);
        return this.mapRowToSystemConfig(row);
      } catch (error: any) {
        logger.error(`Failed to set system config ${key}:`, error);
        throw error;
      }
    });
  }

  async get(key: string): Promise<SystemConfig | null> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM system_settings WHERE key = $1';
      const result = await client.query(query, [key]);
      
      return result.rows.length > 0 ? this.mapRowToSystemConfig(result.rows[0]) : null;
    });
  }

  async getAll(): Promise<SystemConfig[]> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM system_settings ORDER BY key';
      const result = await client.query(query);
      
      return result.rows.map(row => this.mapRowToSystemConfig(row));
    });
  }

  async getByPrefix(prefix: string): Promise<SystemConfig[]> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM system_settings WHERE key LIKE $1 ORDER BY key';
      const result = await client.query(query, [`${prefix}%`]);
      
      return result.rows.map(row => this.mapRowToSystemConfig(row));
    });
  }

  async delete(key: string): Promise<boolean> {
    return this.withClient(async (client) => {
      const query = 'DELETE FROM system_settings WHERE key = $1';
      const result = await client.query(query, [key]);
      
      const deleted = (result.rowCount ?? 0) > 0;
      if (deleted) {
        logger.info(`Deleted system config: ${key}`);
      }
      return deleted;
    });
  }

  async exists(key: string): Promise<boolean> {
    return this.withClient(async (client) => {
      const query = 'SELECT 1 FROM system_settings WHERE key = $1';
      const result = await client.query(query, [key]);
      
      return result.rows.length > 0;
    });
  }

  async count(): Promise<number> {
    return this.withClient(async (client) => {
      const result = await client.query('SELECT COUNT(*) as count FROM system_settings');
      return parseInt(result.rows[0].count, 10);
    });
  }

  // Convenience methods for common configuration patterns
  async getAutomationMode(): Promise<'automatic' | 'review'> {
    const config = await this.get('automation.mode');
    return config?.value?.mode as 'automatic' | 'review' || 'review';
  }

  async setAutomationMode(mode: 'automatic' | 'review'): Promise<SystemConfig> {
    return this.set('automation.mode', { mode });
  }

  async getEngagementThreshold(): Promise<number> {
    const config = await this.get('automation.engagement_threshold');
    return config?.value?.threshold as number || 100;
  }

  async setEngagementThreshold(threshold: number): Promise<SystemConfig> {
    if (threshold < 0) {
      throw new ValidationError('Engagement threshold must be non-negative');
    }
    return this.set('automation.engagement_threshold', { threshold });
  }

  async getPostingWindows(): Promise<Array<{ start: number; end: number }>> {
    const config = await this.get('automation.posting_windows');
    return config?.value?.windows as Array<{ start: number; end: number }> || [
      { start: 9, end: 11 },   // 9-11 AM
      { start: 14, end: 16 },  // 2-4 PM
      { start: 19, end: 21 }   // 7-9 PM
    ];
  }

  async setPostingWindows(windows: Array<{ start: number; end: number }>): Promise<SystemConfig> {
    // Validate posting windows
    for (const window of windows) {
      if (window.start < 0 || window.start > 23 || window.end < 0 || window.end > 23) {
        throw new ValidationError('Posting window hours must be between 0 and 23');
      }
      if (window.start >= window.end) {
        throw new ValidationError('Posting window start must be before end');
      }
    }
    return this.set('automation.posting_windows', { windows });
  }

  async getMaxPostsPerDay(): Promise<number> {
    const config = await this.get('automation.max_posts_per_day');
    return config?.value?.max as number || 5;
  }

  async setMaxPostsPerDay(max: number): Promise<SystemConfig> {
    if (max < 1) {
      throw new ValidationError('Max posts per day must be at least 1');
    }
    return this.set('automation.max_posts_per_day', { max });
  }

  async getMinSpacingHours(): Promise<number> {
    const config = await this.get('automation.min_spacing_hours');
    return config?.value?.hours as number || 4;
  }

  async setMinSpacingHours(hours: number): Promise<SystemConfig> {
    if (hours < 1) {
      throw new ValidationError('Min spacing hours must be at least 1');
    }
    return this.set('automation.min_spacing_hours', { hours });
  }

  // Batch operations for configuration management
  async setMultiple(configs: Array<{ key: string; value: Record<string, unknown> }>): Promise<SystemConfig[]> {
    return this.withTransaction(async (client) => {
      const results: SystemConfig[] = [];
      
      for (const config of configs) {
        this.validateConfig(config.key, config.value);
        
        const query = `
          INSERT INTO system_settings (key, value)
          VALUES ($1, $2)
          ON CONFLICT (key) 
          DO UPDATE SET value = $2, updated_at = NOW()
          RETURNING *
        `;

        const values = [config.key, JSON.stringify(config.value)];
        const result = await client.query(query, values);
        results.push(this.mapRowToSystemConfig(result.rows[0]));
      }
      
      logger.info(`Set ${configs.length} system configurations`);
      return results;
    });
  }

  private validateConfig(key: string, value: Record<string, unknown>): void {
    if (!key || key.trim().length === 0) {
      throw new ValidationError('Configuration key is required', 'key');
    }

    if (key.length > 100) {
      throw new ValidationError('Configuration key cannot exceed 100 characters', 'key');
    }

    if (!value || typeof value !== 'object') {
      throw new ValidationError('Configuration value must be an object', 'value');
    }

    // Validate JSON serialization
    try {
      JSON.stringify(value);
    } catch (error) {
      throw new ValidationError('Configuration value must be JSON serializable', 'value');
    }
  }

  private mapRowToSystemConfig(row: any): SystemConfig {
    return {
      key: row.key,
      value: typeof row.value === 'string' ? JSON.parse(row.value) : row.value,
      updatedAt: new Date(row.updated_at)
    };
  }
}

// Export singleton instance
export const systemConfigRepository = new SystemConfigRepository();