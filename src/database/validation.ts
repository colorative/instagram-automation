import { DesignShot, PostItem, PostStatus } from '../types';
import { ValidationError } from '../types';

/**
 * Validation utilities for data models
 */

export function validateDesignShotData(data: Partial<DesignShot>): void {
  if (data.dribbbleId !== undefined) {
    if (!Number.isInteger(data.dribbbleId) || data.dribbbleId <= 0) {
      throw new ValidationError('dribbbleId must be a positive integer', 'dribbbleId');
    }
  }

  if (data.title !== undefined) {
    if (typeof data.title !== 'string' || data.title.trim().length === 0) {
      throw new ValidationError('title must be a non-empty string', 'title');
    }
    if (data.title.length > 255) {
      throw new ValidationError('title cannot exceed 255 characters', 'title');
    }
  }

  if (data.description !== undefined && data.description !== null) {
    if (typeof data.description !== 'string') {
      throw new ValidationError('description must be a string', 'description');
    }
  }

  if (data.imageUrl !== undefined) {
    if (!isValidUrl(data.imageUrl)) {
      throw new ValidationError('imageUrl must be a valid URL', 'imageUrl');
    }
    if (data.imageUrl.length > 500) {
      throw new ValidationError('imageUrl cannot exceed 500 characters', 'imageUrl');
    }
  }

  if (data.authorName !== undefined) {
    if (typeof data.authorName !== 'string' || data.authorName.trim().length === 0) {
      throw new ValidationError('authorName must be a non-empty string', 'authorName');
    }
    if (data.authorName.length > 100) {
      throw new ValidationError('authorName cannot exceed 100 characters', 'authorName');
    }
  }

  if (data.authorUrl !== undefined) {
    if (!isValidUrl(data.authorUrl)) {
      throw new ValidationError('authorUrl must be a valid URL', 'authorUrl');
    }
    if (data.authorUrl.length > 500) {
      throw new ValidationError('authorUrl cannot exceed 500 characters', 'authorUrl');
    }
  }

  if (data.likes !== undefined) {
    if (!Number.isInteger(data.likes) || data.likes < 0) {
      throw new ValidationError('likes must be a non-negative integer', 'likes');
    }
  }

  if (data.views !== undefined) {
    if (!Number.isInteger(data.views) || data.views < 0) {
      throw new ValidationError('views must be a non-negative integer', 'views');
    }
  }

  if (data.comments !== undefined) {
    if (!Number.isInteger(data.comments) || data.comments < 0) {
      throw new ValidationError('comments must be a non-negative integer', 'comments');
    }
  }

  if (data.aspectRatio !== undefined) {
    if (!['1:1', '4:5'].includes(data.aspectRatio)) {
      throw new ValidationError('aspectRatio must be either "1:1" or "4:5"', 'aspectRatio');
    }
  }

  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags)) {
      throw new ValidationError('tags must be an array', 'tags');
    }
    if (data.tags.some(tag => typeof tag !== 'string')) {
      throw new ValidationError('all tags must be strings', 'tags');
    }
  }

  if (data.createdAt !== undefined) {
    if (!(data.createdAt instanceof Date) || isNaN(data.createdAt.getTime())) {
      throw new ValidationError('createdAt must be a valid Date', 'createdAt');
    }
  }
}

export function validatePostItemData(data: Partial<PostItem>): void {
  if (data.designShotId !== undefined) {
    if (typeof data.designShotId !== 'string' || data.designShotId.trim().length === 0) {
      throw new ValidationError('designShotId must be a non-empty string', 'designShotId');
    }
  }

  if (data.status !== undefined) {
    if (!Object.values(PostStatus).includes(data.status)) {
      throw new ValidationError(`status must be one of: ${Object.values(PostStatus).join(', ')}`, 'status');
    }
  }

  if (data.score !== undefined) {
    if (typeof data.score !== 'number' || data.score < 0) {
      throw new ValidationError('score must be a non-negative number', 'score');
    }
  }

  if (data.caption !== undefined) {
    if (typeof data.caption !== 'string' || data.caption.trim().length === 0) {
      throw new ValidationError('caption must be a non-empty string', 'caption');
    }
  }

  if (data.hashtags !== undefined) {
    if (!Array.isArray(data.hashtags)) {
      throw new ValidationError('hashtags must be an array', 'hashtags');
    }
    if (data.hashtags.some(tag => typeof tag !== 'string')) {
      throw new ValidationError('all hashtags must be strings', 'hashtags');
    }
    if (data.hashtags.length > 30) {
      throw new ValidationError('hashtags cannot exceed 30 items', 'hashtags');
    }
  }

  if (data.localImagePath !== undefined && data.localImagePath !== null) {
    if (typeof data.localImagePath !== 'string') {
      throw new ValidationError('localImagePath must be a string', 'localImagePath');
    }
    if (data.localImagePath.length > 500) {
      throw new ValidationError('localImagePath cannot exceed 500 characters', 'localImagePath');
    }
  }

  if (data.scheduledAt !== undefined && data.scheduledAt !== null) {
    if (!(data.scheduledAt instanceof Date) || isNaN(data.scheduledAt.getTime())) {
      throw new ValidationError('scheduledAt must be a valid Date', 'scheduledAt');
    }
  }

  if (data.publishedAt !== undefined && data.publishedAt !== null) {
    if (!(data.publishedAt instanceof Date) || isNaN(data.publishedAt.getTime())) {
      throw new ValidationError('publishedAt must be a valid Date', 'publishedAt');
    }
  }

  if (data.instagramPostId !== undefined && data.instagramPostId !== null) {
    if (typeof data.instagramPostId !== 'string') {
      throw new ValidationError('instagramPostId must be a string', 'instagramPostId');
    }
    if (data.instagramPostId.length > 100) {
      throw new ValidationError('instagramPostId cannot exceed 100 characters', 'instagramPostId');
    }
  }

  if (data.retryCount !== undefined) {
    if (!Number.isInteger(data.retryCount) || data.retryCount < 0) {
      throw new ValidationError('retryCount must be a non-negative integer', 'retryCount');
    }
  }
}

export function validateSystemConfigData(key: string, value: Record<string, unknown>): void {
  if (!key || typeof key !== 'string' || key.trim().length === 0) {
    throw new ValidationError('key must be a non-empty string', 'key');
  }

  if (key.length > 100) {
    throw new ValidationError('key cannot exceed 100 characters', 'key');
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('value must be an object', 'value');
  }

  // Validate JSON serialization
  try {
    JSON.stringify(value);
  } catch (error) {
    throw new ValidationError('value must be JSON serializable', 'value');
  }
}

export function validateEngagementMetrics(likes: number, views: number, comments: number): void {
  if (!Number.isInteger(likes) || likes < 0) {
    throw new ValidationError('likes must be a non-negative integer');
  }
  if (!Number.isInteger(views) || views < 0) {
    throw new ValidationError('views must be a non-negative integer');
  }
  if (!Number.isInteger(comments) || comments < 0) {
    throw new ValidationError('comments must be a non-negative integer');
  }
}

export function validateScore(score: number): void {
  if (typeof score !== 'number' || score < 0) {
    throw new ValidationError('score must be a non-negative number');
  }
}

export function validateAspectRatio(aspectRatio: string): boolean {
  return ['1:1', '4:5'].includes(aspectRatio);
}

export function validatePostStatusTransition(currentStatus: PostStatus, newStatus: PostStatus): void {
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

export function calculateDesignShotScore(likes: number, views: number, comments: number): number {
  validateEngagementMetrics(likes, views, comments);
  return (likes * 0.6) + (views * 0.3) + (comments * 0.1);
}

// Helper functions
function isValidUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

export function isValidUUID(uuid: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

export function sanitizeString(input: string, maxLength?: number): string {
  let sanitized = input.trim();
  if (maxLength && sanitized.length > maxLength) {
    sanitized = sanitized.substring(0, maxLength);
  }
  return sanitized;
}

export function sanitizeHashtags(hashtags: string[]): string[] {
  return hashtags
    .map(tag => tag.trim().replace(/^#/, '')) // Remove leading # if present
    .filter(tag => tag.length > 0) // Remove empty tags
    .slice(0, 30); // Limit to 30 hashtags
}