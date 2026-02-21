import { config } from '../config';
import { logger } from '../utils/logger';
import { PostItem, PostStatus, ExternalApiError, ValidationError } from '../types';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { InstagramClient } from './instagram-client';
import { SchedulingService } from './scheduling-service';

export interface PublishingResult {
  success: boolean;
  postId?: string;
  instagramPostId?: string;
  error?: string;
  retryCount: number;
}

export interface PublishingOptions {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  retryOnRateLimit: boolean;
}

export class PublishingService {
  private readonly postItemRepository: PostItemRepository;
  private readonly instagramClient: InstagramClient;
  private readonly schedulingService: SchedulingService;
  private readonly defaultOptions: PublishingOptions;

  constructor(
    postItemRepository: PostItemRepository,
    instagramClient: InstagramClient,
    schedulingService: SchedulingService
  ) {
    this.postItemRepository = postItemRepository;
    this.instagramClient = instagramClient;
    this.schedulingService = schedulingService;
    this.defaultOptions = {
      maxRetries: 3,
      baseDelayMs: 1000,
      maxDelayMs: 30000,
      retryOnRateLimit: true
    };
  }

  /**
   * Publish a single post with retry logic
   */
  async publishPost(
    postId: string,
    options: Partial<PublishingOptions> = {}
  ): Promise<PublishingResult> {
    const opts = { ...this.defaultOptions, ...options };
    
    logger.info(`Starting publication process for post ${postId}`);

    try {
      // Get the post item
      const postItem = await this.postItemRepository.findById(postId);
      if (!postItem) {
        throw new ValidationError(`Post ${postId} not found`);
      }

      // Validate post is ready for publishing
      this.validatePostForPublishing(postItem);

      // Attempt to publish with retry logic
      const result = await this.publishWithRetry(postItem, opts);

      // Update post status based on result
      if (result.success && result.instagramPostId) {
        await this.postItemRepository.update(postId, {
          status: PostStatus.POSTED,
          publishedAt: new Date(),
          instagramPostId: result.instagramPostId,
          errorMessage: null
        });

        logger.info(`Successfully published post ${postId} to Instagram`, {
          instagramPostId: result.instagramPostId,
          retryCount: result.retryCount
        });
      } else {
        await this.postItemRepository.update(postId, {
          status: PostStatus.FAILED,
          errorMessage: result.error || 'Unknown publishing error',
          retryCount: result.retryCount
        });

        logger.error(`Failed to publish post ${postId} after ${result.retryCount} attempts`, {
          error: result.error
        });
      }

      return result;

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      logger.error(`Publishing process failed for post ${postId}`, {
        error: errorMessage
      });

      // Update post status to failed
      try {
        await this.postItemRepository.update(postId, {
          status: PostStatus.FAILED,
          errorMessage: errorMessage
        });
      } catch (updateError) {
        logger.error(`Failed to update post status after publishing error`, {
          postId,
          updateError: updateError instanceof Error ? updateError.message : String(updateError)
        });
      }

      return {
        success: false,
        postId,
        error: errorMessage,
        retryCount: 0
      };
    }
  }

  /**
   * Publish multiple posts with rate limiting and error handling
   */
  async publishPosts(
    postIds: string[],
    options: Partial<PublishingOptions> = {}
  ): Promise<PublishingResult[]> {
    logger.info(`Publishing ${postIds.length} posts`);

    const results: PublishingResult[] = [];
    
    for (const postId of postIds) {
      try {
        // Check rate limits before attempting to publish
        if (!this.instagramClient.canMakePost()) {
          logger.warn(`Daily post limit reached, skipping post ${postId}`);
          
          // Reschedule for tomorrow
          await this.rescheduleForTomorrow(postId);
          
          results.push({
            success: false,
            postId,
            error: 'Daily post limit reached, rescheduled for tomorrow',
            retryCount: 0
          });
          continue;
        }

        const result = await this.publishPost(postId, options);
        results.push(result);

        // Add delay between posts to respect rate limits
        if (result.success) {
          await this.delay(2000); // 2 second delay between successful posts
        }

      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logger.error(`Failed to publish post ${postId}`, { error: errorMessage });
        
        results.push({
          success: false,
          postId,
          error: errorMessage,
          retryCount: 0
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    logger.info(`Published ${successCount}/${postIds.length} posts successfully`);

    return results;
  }

  /**
   * Get posts that are ready for publishing
   */
  async getPostsReadyForPublishing(): Promise<PostItem[]> {
    return this.schedulingService.getPostsReadyForPublishing();
  }

  /**
   * Process all posts ready for publishing
   */
  async processScheduledPosts(options: Partial<PublishingOptions> = {}): Promise<PublishingResult[]> {
    logger.info('Processing scheduled posts ready for publishing');

    try {
      const readyPosts = await this.getPostsReadyForPublishing();
      
      if (readyPosts.length === 0) {
        logger.info('No posts ready for publishing');
        return [];
      }

      logger.info(`Found ${readyPosts.length} posts ready for publishing`);
      
      const postIds = readyPosts.map(post => post.id);
      return this.publishPosts(postIds, options);

    } catch (error) {
      logger.error('Failed to process scheduled posts', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Publish with exponential backoff retry logic
   */
  private async publishWithRetry(
    postItem: PostItem,
    options: PublishingOptions
  ): Promise<PublishingResult> {
    let lastError: Error | null = null;
    let retryCount = 0;

    for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
      try {
        // Check if we can make the request
        if (!this.instagramClient.canMakeRequest()) {
          const resetTime = this.instagramClient.getRateLimitResetTime();
          throw new ExternalApiError(
            'Instagram',
            `Rate limit exceeded. Resets at ${resetTime.toISOString()}`
          );
        }

        // Attempt to publish
        const instagramPostId = await this.instagramClient.publishPost(
          postItem.localImagePath || postItem.designShotId, // Use local path or fallback
          postItem.caption
        );

        return {
          success: true,
          postId: postItem.id,
          instagramPostId,
          retryCount: attempt
        };

      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        retryCount = attempt;

        logger.warn(`Publishing attempt ${attempt + 1} failed for post ${postItem.id}`, {
          error: lastError.message,
          willRetry: attempt < options.maxRetries
        });

        // Don't retry on certain errors
        if (!this.shouldRetry(lastError, options)) {
          logger.info(`Not retrying due to error type: ${lastError.message}`);
          break;
        }

        // Don't delay after the last attempt
        if (attempt < options.maxRetries) {
          const delay = this.calculateRetryDelay(attempt, options);
          logger.debug(`Waiting ${delay}ms before retry`);
          await this.delay(delay);
        }
      }
    }

    return {
      success: false,
      postId: postItem.id,
      error: lastError?.message || 'Unknown error',
      retryCount
    };
  }

  /**
   * Determine if an error should trigger a retry
   */
  private shouldRetry(error: Error, options: PublishingOptions): boolean {
    // Don't retry on validation errors
    if (error instanceof ValidationError) {
      return false;
    }

    // Handle rate limit errors based on options
    if (error instanceof ExternalApiError) {
      if (error.message.includes('Rate limit') || error.message.includes('rate limit')) {
        return options.retryOnRateLimit;
      }

      // Don't retry on authentication errors
      if (error.message.includes('authentication') || error.message.includes('unauthorized')) {
        return false;
      }

      // Don't retry on invalid media errors
      if (error.message.includes('invalid media') || error.message.includes('media not found')) {
        return false;
      }
    }

    // Retry on network errors and temporary failures
    return true;
  }

  /**
   * Calculate retry delay with exponential backoff and jitter
   */
  private calculateRetryDelay(attempt: number, options: PublishingOptions): number {
    const exponentialDelay = options.baseDelayMs * Math.pow(2, attempt);
    const jitter = Math.random() * 1000; // Add up to 1 second of jitter
    const delay = Math.min(exponentialDelay + jitter, options.maxDelayMs);
    
    return Math.floor(delay);
  }

  /**
   * Validate that a post is ready for publishing
   */
  private validatePostForPublishing(postItem: PostItem): void {
    if (postItem.status !== PostStatus.SCHEDULED) {
      throw new ValidationError(`Post ${postItem.id} is not scheduled for publishing (status: ${postItem.status})`);
    }

    if (!postItem.scheduledAt) {
      throw new ValidationError(`Post ${postItem.id} has no scheduled time`);
    }

    if (postItem.scheduledAt > new Date()) {
      throw new ValidationError(`Post ${postItem.id} is not yet ready for publishing (scheduled for ${postItem.scheduledAt.toISOString()})`);
    }

    if (!postItem.caption || postItem.caption.trim().length === 0) {
      throw new ValidationError(`Post ${postItem.id} has no caption`);
    }

    if (!postItem.localImagePath) {
      throw new ValidationError(`Post ${postItem.id} has no local image path`);
    }
  }

  /**
   * Reschedule a post for tomorrow
   */
  private async rescheduleForTomorrow(postId: string): Promise<void> {
    try {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(0, 0, 0, 0);

      await this.schedulingService.schedulePost(postId);
      
      logger.info(`Rescheduled post ${postId} for tomorrow due to rate limits`);
    } catch (error) {
      logger.error(`Failed to reschedule post ${postId}`, {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Utility method to add delay
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get publishing statistics
   */
  async getPublishingStats(days: number = 7): Promise<{
    totalPosts: number;
    successfulPosts: number;
    failedPosts: number;
    averageRetries: number;
  }> {
    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    try {
      const posts = await this.postItemRepository.findByDateRange(startDate, endDate);
      
      const publishedPosts = posts.filter(post => 
        post.status === PostStatus.POSTED || post.status === PostStatus.FAILED
      );

      const successfulPosts = publishedPosts.filter(post => post.status === PostStatus.POSTED);
      const failedPosts = publishedPosts.filter(post => post.status === PostStatus.FAILED);
      
      const totalRetries = publishedPosts.reduce((sum, post) => sum + post.retryCount, 0);
      const averageRetries = publishedPosts.length > 0 ? totalRetries / publishedPosts.length : 0;

      return {
        totalPosts: publishedPosts.length,
        successfulPosts: successfulPosts.length,
        failedPosts: failedPosts.length,
        averageRetries: Math.round(averageRetries * 100) / 100
      };

    } catch (error) {
      logger.error('Failed to get publishing stats', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }
}

// Export singleton instance
import { postItemRepository } from '../database/repositories/post-item.repository';
import { instagramClient } from './instagram-client';
import { schedulingService } from './scheduling-service';

export const publishingService = new PublishingService(
  postItemRepository,
  instagramClient,
  schedulingService
);