import { PoolClient } from 'pg';
import { BaseRepository } from './base';
import { PostItem, PostStatus } from '../../types';
import { ValidationError, NotFoundError } from '../../types';
import { logger } from '../../utils/logger';

export class PostItemRepository extends BaseRepository {
  async create(postItem: Omit<PostItem, 'id' | 'createdAt' | 'updatedAt'>): Promise<PostItem> {
    this.validatePostItem(postItem);

    return this.withClient(async (client) => {
      const query = `
        INSERT INTO post_items (
          design_shot_id, status, score, caption, hashtags, local_image_path,
          scheduled_at, published_at, instagram_post_id, error_message, retry_count
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
      `;

      const values = [
        postItem.designShotId,
        postItem.status,
        postItem.score,
        postItem.caption,
        JSON.stringify(postItem.hashtags),
        postItem.localImagePath,
        postItem.scheduledAt,
        postItem.publishedAt,
        postItem.instagramPostId,
        postItem.errorMessage,
        postItem.retryCount
      ];

      try {
        const result = await client.query(query, values);
        const row = result.rows[0];
        
        logger.info(`Created post item with ID: ${row.id}`);
        return this.mapRowToPostItem(row);
      } catch (error: any) {
        logger.error('Failed to create post item:', error);
        throw error;
      }
    });
  }

  async findById(id: string): Promise<PostItem | null> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM post_items WHERE id = $1';
      const result = await client.query(query, [id]);
      
      return result.rows.length > 0 ? this.mapRowToPostItem(result.rows[0]) : null;
    });
  }

  async findByDesignShotId(designShotId: string): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM post_items WHERE design_shot_id = $1 ORDER BY created_at DESC';
      const result = await client.query(query, [designShotId]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async findByStatus(status: PostStatus): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM post_items WHERE status = $1 ORDER BY created_at DESC';
      const result = await client.query(query, [status]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async findByStatuses(statuses: PostStatus[]): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const query = 'SELECT * FROM post_items WHERE status = ANY($1) ORDER BY created_at DESC';
      const result = await client.query(query, [statuses]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async findScheduledBefore(date: Date): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const query = `
        SELECT * FROM post_items 
        WHERE status = 'scheduled' AND scheduled_at <= $1
        ORDER BY scheduled_at ASC
      `;
      const result = await client.query(query, [date]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async findPendingReviewOlderThan(hours: number): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const cutoffDate = new Date(Date.now() - hours * 60 * 60 * 1000);
      const query = `
        SELECT * FROM post_items 
        WHERE status = 'pending_review' AND created_at <= $1
        ORDER BY created_at ASC
      `;
      const result = await client.query(query, [cutoffDate]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async findTopByScore(limit: number, statuses?: PostStatus[]): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      let query = 'SELECT * FROM post_items';
      const values: any[] = [];

      if (statuses && statuses.length > 0) {
        query += ' WHERE status = ANY($1)';
        values.push(statuses);
      }

      query += ' ORDER BY score DESC, created_at DESC LIMIT $' + (values.length + 1);
      values.push(limit);

      const result = await client.query(query, values);
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async updateStatus(id: string, status: PostStatus, errorMessage?: string): Promise<PostItem> {
    const existingItem = await this.findById(id);
    if (!existingItem) {
      throw new NotFoundError('PostItem', id);
    }

    this.validateStatusTransition(existingItem.status, status);

    return this.withClient(async (client) => {
      const updates: string[] = ['status = $2'];
      const values: any[] = [id, status];
      let paramIndex = 3;

      // Set timestamps based on status
      if (status === PostStatus.POSTED) {
        updates.push(`published_at = $${paramIndex}`);
        values.push(new Date());
        paramIndex++;
      } else if (status === PostStatus.SCHEDULED && !existingItem.scheduledAt) {
        updates.push(`scheduled_at = $${paramIndex}`);
        values.push(new Date());
        paramIndex++;
      }

      // Handle error message
      if (errorMessage !== undefined) {
        updates.push(`error_message = $${paramIndex}`);
        values.push(errorMessage);
        paramIndex++;
      }

      // Increment retry count for failed status
      if (status === PostStatus.FAILED) {
        updates.push(`retry_count = retry_count + 1`);
      }

      const query = `
        UPDATE post_items 
        SET ${updates.join(', ')}
        WHERE id = $1
        RETURNING *
      `;

      const result = await client.query(query, values);
      logger.info(`Updated post item ${id} status to ${status}`);
      return this.mapRowToPostItem(result.rows[0]);
    });
  }

  async update(id: string, updates: Partial<Omit<PostItem, 'id' | 'createdAt' | 'updatedAt'>>): Promise<PostItem> {
    const existingItem = await this.findById(id);
    if (!existingItem) {
      throw new NotFoundError('PostItem', id);
    }

    return this.withClient(async (client) => {
      const fields: string[] = [];
      const values: any[] = [];
      let paramIndex = 1;

      Object.entries(updates).forEach(([key, value]) => {
        if (value !== undefined) {
          const dbField = this.mapFieldToColumn(key);
          fields.push(`${dbField} = $${paramIndex}`);
          values.push(key === 'hashtags' ? JSON.stringify(value) : value);
          paramIndex++;
        }
      });

      if (fields.length === 0) {
        return existingItem;
      }

      const query = `
        UPDATE post_items 
        SET ${fields.join(', ')}
        WHERE id = $${paramIndex}
        RETURNING *
      `;
      values.push(id);

      const result = await client.query(query, values);
      logger.info(`Updated post item with ID: ${id}`);
      return this.mapRowToPostItem(result.rows[0]);
    });
  }

  async delete(id: string): Promise<boolean> {
    return this.withClient(async (client) => {
      const query = 'DELETE FROM post_items WHERE id = $1';
      const result = await client.query(query, [id]);
      
      const deleted = (result.rowCount ?? 0) > 0;
      if (deleted) {
        logger.info(`Deleted post item with ID: ${id}`);
      }
      return deleted;
    });
  }

  async countByStatus(status: PostStatus): Promise<number> {
    return this.withClient(async (client) => {
      const result = await client.query('SELECT COUNT(*) as count FROM post_items WHERE status = $1', [status]);
      return parseInt(result.rows[0].count, 10);
    });
  }

  async countByDateRange(startDate: Date, endDate: Date): Promise<number> {
    return this.withClient(async (client) => {
      const query = 'SELECT COUNT(*) as count FROM post_items WHERE created_at >= $1 AND created_at <= $2';
      const result = await client.query(query, [startDate, endDate]);
      return parseInt(result.rows[0].count, 10);
    });
  }

  async findByDateRange(startDate: Date, endDate: Date): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const query = `
        SELECT * FROM post_items 
        WHERE (scheduled_at >= $1 AND scheduled_at <= $2) 
           OR (published_at >= $1 AND published_at <= $2)
        ORDER BY COALESCE(scheduled_at, published_at, created_at) ASC
      `;
      const result = await client.query(query, [startDate, endDate]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  async findByUpdatedBefore(date: Date): Promise<PostItem[]> {
    return this.withClient(async (client) => {
      const query = `
        SELECT * FROM post_items 
        WHERE updated_at <= $1
        ORDER BY updated_at ASC
      `;
      const result = await client.query(query, [date]);
      
      return result.rows.map(row => this.mapRowToPostItem(row));
    });
  }

  private validatePostItem(postItem: Omit<PostItem, 'id' | 'createdAt' | 'updatedAt'>): void {
    if (!postItem.designShotId || postItem.designShotId.trim().length === 0) {
      throw new ValidationError('designShotId is required', 'designShotId');
    }

    if (!Object.values(PostStatus).includes(postItem.status)) {
      throw new ValidationError('Invalid post status', 'status');
    }

    if (typeof postItem.score !== 'number' || postItem.score < 0) {
      throw new ValidationError('score must be a non-negative number', 'score');
    }

    if (!postItem.caption || postItem.caption.trim().length === 0) {
      throw new ValidationError('caption is required', 'caption');
    }

    if (!Array.isArray(postItem.hashtags)) {
      throw new ValidationError('hashtags must be an array', 'hashtags');
    }

    if (postItem.hashtags.length > 30) {
      throw new ValidationError('hashtags cannot exceed 30 items', 'hashtags');
    }

    if (postItem.retryCount < 0) {
      throw new ValidationError('retryCount cannot be negative', 'retryCount');
    }
  }

  private validateStatusTransition(currentStatus: PostStatus, newStatus: PostStatus): void {
    const validTransitions: Record<PostStatus, PostStatus[]> = {
      [PostStatus.DRAFT]: [PostStatus.PENDING_REVIEW, PostStatus.SCHEDULED, PostStatus.FAILED],
      [PostStatus.PENDING_REVIEW]: [PostStatus.SCHEDULED, PostStatus.REJECTED, PostStatus.FAILED],
      [PostStatus.SCHEDULED]: [PostStatus.POSTED, PostStatus.FAILED],
      [PostStatus.POSTED]: [], // Terminal state
      [PostStatus.FAILED]: [PostStatus.SCHEDULED, PostStatus.REJECTED], // Can retry or reject
      [PostStatus.REJECTED]: [] // Terminal state
    };

    const allowedTransitions = validTransitions[currentStatus] || [];
    if (!allowedTransitions.includes(newStatus)) {
      throw new ValidationError(
        `Invalid status transition from ${currentStatus} to ${newStatus}`,
        'status'
      );
    }
  }

  private mapFieldToColumn(field: string): string {
    const fieldMap: Record<string, string> = {
      designShotId: 'design_shot_id',
      localImagePath: 'local_image_path',
      scheduledAt: 'scheduled_at',
      publishedAt: 'published_at',
      instagramPostId: 'instagram_post_id',
      errorMessage: 'error_message',
      retryCount: 'retry_count'
    };

    return fieldMap[field] || field;
  }

  private mapRowToPostItem(row: any): PostItem {
    return {
      id: row.id,
      designShotId: row.design_shot_id,
      status: row.status as PostStatus,
      score: parseFloat(row.score),
      caption: row.caption,
      hashtags: Array.isArray(row.hashtags) ? row.hashtags : [],
      localImagePath: this.mapRowToOptionalString(row, 'local_image_path'),
      scheduledAt: this.mapRowToDate(row, 'scheduled_at'),
      publishedAt: this.mapRowToDate(row, 'published_at'),
      instagramPostId: this.mapRowToOptionalString(row, 'instagram_post_id'),
      errorMessage: this.mapRowToOptionalString(row, 'error_message'),
      retryCount: row.retry_count || 0,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at)
    };
  }
}

// Export singleton instance
export const postItemRepository = new PostItemRepository();