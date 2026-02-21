// Core domain types
export interface DesignShot {
  id: string;
  dribbbleId: number;
  title: string;
  description: string | null;
  imageUrl: string;
  authorName: string;
  authorUrl: string;
  likes: number;
  views: number;
  comments: number;
  createdAt: Date;
  aspectRatio: '1:1' | '4:5';
  tags: string[];
  ingestedAt?: Date;
}

export interface PostItem {
  id: string;
  designShotId: string;
  status: PostStatus;
  score: number;
  caption: string;
  hashtags: string[];
  localImagePath: string | null;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  instagramPostId: string | null;
  errorMessage: string | null;
  retryCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export enum PostStatus {
  DRAFT = 'draft',
  PENDING_REVIEW = 'pending_review',
  SCHEDULED = 'scheduled',
  POSTED = 'posted',
  FAILED = 'failed',
  REJECTED = 'rejected'
}

export interface SystemConfig {
  key: string;
  value: Record<string, unknown>;
  updatedAt: Date;
}

// API response types
export interface DribbbleApiResponse {
  id: number;
  title: string;
  description: string | null;
  images: {
    hidpi?: string;
    normal: string;
  };
  user: {
    name: string;
    html_url: string;
  };
  likes_count: number;
  views_count: number;
  comments_count: number;
  created_at: string;
  tags: string[];
}

export interface InstagramApiResponse {
  id: string;
  permalink: string;
}

// Service interfaces
export interface EngagementMetrics {
  likes: number;
  views: number;
  comments: number;
}

export interface TimeWindow {
  start: number; // hour of day (0-23)
  end: number;   // hour of day (0-23)
}

export interface FilterCriteria {
  dateHours: number;
  engagementThreshold: number;
  aspectRatios: ('1:1' | '4:5')[];
}

export interface ScoringWeights {
  likes: number;
  views: number;
  comments: number;
}

// Queue job types
export interface IngestionJobData {
  targetDate: string;
  maxShots: number;
}

export interface ProcessingJobData {
  designShotId: string;
  automationMode: 'automatic' | 'review';
}

export interface PublishingJobData {
  postItemId: string;
  scheduledAt: Date;
}

export interface CleanupJobData {
  type: 'image-cleanup' | 'storage-monitoring' | 'database-cleanup';
  retentionDays?: number;
}

// Error types
export class AppError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public isOperational: boolean = true
  ) {
    super(message);
    this.name = 'AppError';
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, public field?: string) {
    super(message, 'VALIDATION_ERROR', 400);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string, id?: string) {
    const message = id ? `${resource} with id ${id} not found` : `${resource} not found`;
    super(message, 'NOT_FOUND', 404);
    this.name = 'NotFoundError';
  }
}

export class ExternalApiError extends AppError {
  constructor(service: string, message: string, public originalError?: Error) {
    super(`${service} API error: ${message}`, 'EXTERNAL_API_ERROR', 502);
    this.name = 'ExternalApiError';
  }
}

// Notification types
export interface PendingReviewNotification {
  postId: string;
  title: string;
  hoursOverdue: number;
  createdAt: Date;
  designShotId: string;
}