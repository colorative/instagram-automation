import { PoolClient } from 'pg';
import { BaseRepository } from './base';
import { DesignShot } from '../../types';
import { ValidationError, NotFoundError } from '../../types';
import { logger } from '../../utils/logger';

export class DesignShotRepository extends BaseRepository {
  async create(designShot: Omit<DesignShot, 'id'> | Omit<DesignShot, 'id' | 'ingestedAt'>): Promise<DesignShot> {
    this.validateDesignShot(designShot);

    return this.withClient(async (client) => {
      const hasIngestedAt = 'ingestedAt' in designShot && designShot.ingestedAt;
      
      const query = hasIngestedAt ? `
        INSERT INTO design_shots (
          dribbble_id, title, description, image_url, author_name, author_url,
          likes, views, comments, aspect_ratio, tags, created_at, ingested_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *
      ` : `
        INSERT INTO design_shots (
          dribbble_id, title, description, image_url, author_name, author_url,
          likes, views, comments, aspect_ratio, tags, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *
      `;

      const values = [
        designShot.dribbbleId,
        designShot.title,
        designShot.description,
        designShot.imageUrl,
        designShot.authorName,
        designShot.authorUrl,
        designShot.likes,
        designShot.views,
        designShot.comments,
        designShot.aspectRatio,
        JSON.stringify(designShot.tags),
        designShot.createdAt
      ];

      if (hasIngestedAt) {
        values.push((designShot as any).ingestedAt);
      }

      try {
        const result = await client.query(query, values);
        const row = result.rows[0];
        
        logger.info(`Created design shot with ID: ${row.id}`);
        return this.mapRowToDesignShot(row);
      } catch (error: any) {
        if (error.code === '23505') { // Unique constraint violation
          throw new ValidationError(`Design shot with Dribbble ID ${designShot.dribbbleId} already exists`);
        }
        logger.error('Failed to create design shot:', error);
        throw error;
      }
    });
  }

  async findById(id: string): Promise<DesignShot | null> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM design_shots WHERE id = $1';
      const result = await client.query(query, [id]);
      
      return result.rows.length > 0 ? this.mapRowToDesignShot(result.rows[0]) : null;
    });
  }

  async findByDribbbleId(dribbbleId: number): Promise<DesignShot | null> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM design_shots WHERE dribbble_id = $1';
      const result = await client.query(query, [dribbbleId]);
      
      return result.rows.length > 0 ? this.mapRowToDesignShot(result.rows[0]) : null;
    });
  }

  async findByDateRange(startDate: Date, endDate: Date): Promise<DesignShot[]> {
    return this.withClient(async (client) => {
      const query = `
        SELECT * FROM design_shots 
        WHERE created_at >= $1 AND created_at <= $2
        ORDER BY created_at DESC
      `;
      const result = await client.query(query, [startDate, endDate]);
      
      return result.rows.map(row => this.mapRowToDesignShot(row));
    });
  }

  async findByEngagementThreshold(threshold: number, aspectRatios?: ('1:1' | '4:5')[]): Promise<DesignShot[]> {
    return this.withClient(async (client) => {
      let query = 'SELECT * FROM design_shots WHERE likes >= $1';
      const values: any[] = [threshold];

      if (aspectRatios && aspectRatios.length > 0) {
        query += ' AND aspect_ratio = ANY($2)';
        values.push(aspectRatios);
      }

      query += ' ORDER BY likes DESC, created_at DESC';
      
      const result = await client.query(query, values);
      return result.rows.map(row => this.mapRowToDesignShot(row));
    });
  }

  async findTopByScore(limit: number, startDate?: Date, endDate?: Date): Promise<DesignShot[]> {
    return this.withClient(async (client) => {
      let query = `
        SELECT *, 
               (likes * 0.6 + views * 0.3 + comments * 0.1) as calculated_score
        FROM design_shots
      `;
      const values: any[] = [];

      if (startDate && endDate) {
        query += ' WHERE created_at >= $1 AND created_at <= $2';
        values.push(startDate, endDate);
      }

      query += ' ORDER BY calculated_score DESC, created_at DESC LIMIT $' + (values.length + 1);
      values.push(limit);

      const result = await client.query(query, values);
      return result.rows.map(row => this.mapRowToDesignShot(row));
    });
  }

  async update(id: string, updates: Partial<Omit<DesignShot, 'id' | 'ingestedAt'>>): Promise<DesignShot> {
    const existingShot = await this.findById(id);
    if (!existingShot) {
      throw new NotFoundError('DesignShot', id);
    }

    return this.withClient(async (client) => {
      const fields: string[] = [];
      const values: any[] = [];
      let paramIndex = 1;

      Object.entries(updates).forEach(([key, value]) => {
        if (value !== undefined) {
          const dbField = this.mapFieldToColumn(key);
          fields.push(`${dbField} = $${paramIndex}`);
          values.push(key === 'tags' ? JSON.stringify(value) : value);
          paramIndex++;
        }
      });

      if (fields.length === 0) {
        return existingShot;
      }

      const query = `
        UPDATE design_shots 
        SET ${fields.join(', ')}
        WHERE id = $${paramIndex}
        RETURNING *
      `;
      values.push(id);

      const result = await client.query(query, values);
      logger.info(`Updated design shot with ID: ${id}`);
      return this.mapRowToDesignShot(result.rows[0]);
    });
  }

  async delete(id: string): Promise<boolean> {
    return this.withClient(async (client) => {
      const query = 'DELETE FROM design_shots WHERE id = $1';
      const result = await client.query(query, [id]);
      
      const deleted = (result.rowCount ?? 0) > 0;
      if (deleted) {
        logger.info(`Deleted design shot with ID: ${id}`);
      }
      return deleted;
    });
  }

  async count(): Promise<number> {
    return this.withClient(async (client) => {
      const result = await client.query('SELECT COUNT(*) as count FROM design_shots');
      return parseInt(result.rows[0].count, 10);
    });
  }

  async countByDateRange(startDate: Date, endDate: Date): Promise<number> {
    return this.withClient(async (client) => {
      const query = `
        SELECT COUNT(*) as count FROM design_shots 
        WHERE created_at >= $1 AND created_at <= $2
      `;
      const result = await client.query(query, [startDate, endDate]);
      return parseInt(result.rows[0].count, 10);
    });
  }

  async findLatest(limit: number): Promise<DesignShot[]> {
    return this.withClient(async (client) => {
      const query = `
        SELECT * FROM design_shots 
        ORDER BY ingested_at DESC NULLS LAST, created_at DESC 
        LIMIT $1
      `;
      const result = await client.query(query, [limit]);
      return result.rows.map(row => this.mapRowToDesignShot(row));
    });
  }

  private validateDesignShot(designShot: Omit<DesignShot, 'id'> | Omit<DesignShot, 'id' | 'ingestedAt'>): void {
    if (!designShot.dribbbleId || designShot.dribbbleId <= 0) {
      throw new ValidationError('dribbbleId must be a positive number', 'dribbbleId');
    }

    if (!designShot.title || designShot.title.trim().length === 0) {
      throw new ValidationError('title is required', 'title');
    }

    if (!designShot.imageUrl || !this.isValidUrl(designShot.imageUrl)) {
      throw new ValidationError('imageUrl must be a valid URL', 'imageUrl');
    }

    if (!designShot.authorName || designShot.authorName.trim().length === 0) {
      throw new ValidationError('authorName is required', 'authorName');
    }

    if (!designShot.authorUrl || !this.isValidUrl(designShot.authorUrl)) {
      throw new ValidationError('authorUrl must be a valid URL', 'authorUrl');
    }

    if (!['1:1', '4:5'].includes(designShot.aspectRatio)) {
      throw new ValidationError('aspectRatio must be either 1:1 or 4:5', 'aspectRatio');
    }

    if (designShot.likes < 0 || designShot.views < 0 || designShot.comments < 0) {
      throw new ValidationError('engagement metrics cannot be negative');
    }

    if (!designShot.createdAt || !(designShot.createdAt instanceof Date)) {
      throw new ValidationError('createdAt must be a valid Date', 'createdAt');
    }

    if (!Array.isArray(designShot.tags)) {
      throw new ValidationError('tags must be an array', 'tags');
    }
  }

  private isValidUrl(url: string): boolean {
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  }

  private mapFieldToColumn(field: string): string {
    const fieldMap: Record<string, string> = {
      dribbbleId: 'dribbble_id',
      imageUrl: 'image_url',
      authorName: 'author_name',
      authorUrl: 'author_url',
      aspectRatio: 'aspect_ratio',
      createdAt: 'created_at'
    };

    return fieldMap[field] || field;
  }

  private mapRowToDesignShot(row: any): DesignShot {
    return {
      id: row.id,
      dribbbleId: row.dribbble_id,
      title: row.title,
      description: row.description,
      imageUrl: row.image_url,
      authorName: row.author_name,
      authorUrl: row.author_url,
      likes: row.likes,
      views: row.views,
      comments: row.comments,
      aspectRatio: row.aspect_ratio,
      tags: Array.isArray(row.tags) ? row.tags : [],
      createdAt: new Date(row.created_at),
      ...(row.ingested_at && { ingestedAt: new Date(row.ingested_at) })
    };
  }
}

// Export singleton instance
export const designShotRepository = new DesignShotRepository();