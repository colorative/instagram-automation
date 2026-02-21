import { PostItem, PostStatus, DesignShot, ValidationError, NotFoundError, PendingReviewNotification } from '../types';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { SystemConfigRepository } from '../database/repositories/system-config.repository';
import { logger } from '../utils/logger';

export interface PostLifecycleOptions {
  automationMode?: 'automatic' | 'review';
  skipValidation?: boolean;
}

export interface StatusTransitionResult {
  postItem: PostItem;
  previousStatus: PostStatus;
  timestamp: Date;
}

export class PostLifecycleService {
  constructor(
    private postItemRepository: PostItemRepository,
    private systemConfigRepository: SystemConfigRepository
  ) {}

  /**
   * Create a new post item from a design shot
   */
  async createPostItem(
    designShot: DesignShot,
    caption: string,
    hashtags: string[],
    score: number,
    options: PostLifecycleOptions = {}
  ): Promise<PostItem> {
    const automationMode = options.automationMode || await this.systemConfigRepository.getAutomationMode();
    
    const postItemData = {
      designShotId: designShot.id,
      status: PostStatus.DRAFT,
      score,
      caption,
      hashtags,
      localImagePath: null,
      scheduledAt: null,
      publishedAt: null,
      instagramPostId: null,
      errorMessage: null,
      retryCount: 0
    };

    const postItem = await this.postItemRepository.create(postItemData);
    
    logger.info(`Created post item ${postItem.id} for design shot ${designShot.id} in ${automationMode} mode`);
    
    return postItem;
  }

  /**
   * Transition a post to the next appropriate status based on automation mode
   */
  async processPostForAutomation(postId: string, options: PostLifecycleOptions = {}): Promise<StatusTransitionResult> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    const automationMode = options.automationMode || await this.systemConfigRepository.getAutomationMode();
    const previousStatus = postItem.status;
    
    let newStatus: PostStatus;
    
    // Determine next status based on current status and automation mode
    switch (postItem.status) {
      case PostStatus.DRAFT:
        newStatus = automationMode === 'automatic' ? PostStatus.SCHEDULED : PostStatus.PENDING_REVIEW;
        break;
      
      case PostStatus.PENDING_REVIEW:
        // This should only be called after manual approval
        newStatus = PostStatus.SCHEDULED;
        break;
      
      default:
        throw new ValidationError(`Cannot process post in status ${postItem.status} for automation`);
    }

    const updatedPostItem = await this.transitionStatus(postId, newStatus);
    
    logger.info(`Processed post ${postId} for automation: ${previousStatus} → ${newStatus} (mode: ${automationMode})`);
    
    return {
      postItem: updatedPostItem,
      previousStatus,
      timestamp: new Date()
    };
  }

  /**
   * Transition a post item to a new status with validation
   */
  async transitionStatus(
    postId: string, 
    newStatus: PostStatus, 
    errorMessage?: string
  ): Promise<PostItem> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    const previousStatus = postItem.status;
    
    // Use repository's built-in validation for status transitions
    const updatedPostItem = await this.postItemRepository.updateStatus(postId, newStatus, errorMessage);
    
    // Log the transition with timestamp tracking
    logger.info(`Post ${postId} status transition: ${previousStatus} → ${newStatus}`, {
      postId,
      previousStatus,
      newStatus,
      timestamp: new Date().toISOString(),
      errorMessage
    });

    return updatedPostItem;
  }

  /**
   * Mark a post as published with Instagram post ID
   */
  async markAsPublished(postId: string, instagramPostId: string): Promise<PostItem> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    if (postItem.status !== PostStatus.SCHEDULED) {
      throw new ValidationError(`Cannot mark post as published from status ${postItem.status}`);
    }

    // Update both status and Instagram post ID
    const updatedPostItem = await this.postItemRepository.update(postId, {
      instagramPostId,
      publishedAt: new Date()
    });

    // Then transition status to POSTED
    const finalPostItem = await this.transitionStatus(postId, PostStatus.POSTED);
    
    logger.info(`Post ${postId} successfully published to Instagram with ID ${instagramPostId}`);
    
    return finalPostItem;
  }

  /**
   * Mark a post as failed with error details
   */
  async markAsFailed(postId: string, errorMessage: string): Promise<PostItem> {
    const updatedPostItem = await this.transitionStatus(postId, PostStatus.FAILED, errorMessage);
    
    logger.error(`Post ${postId} marked as failed: ${errorMessage}`);
    
    return updatedPostItem;
  }

  /**
   * Approve a post in pending review status
   */
  async approvePost(postId: string): Promise<PostItem> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    if (postItem.status !== PostStatus.PENDING_REVIEW) {
      throw new ValidationError(`Cannot approve post in status ${postItem.status}`);
    }

    const updatedPostItem = await this.transitionStatus(postId, PostStatus.SCHEDULED);
    
    logger.info(`Post ${postId} approved and scheduled for publishing`);
    
    return updatedPostItem;
  }

  /**
   * Reject a post in pending review status
   */
  async rejectPost(postId: string, reason?: string): Promise<PostItem> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    if (postItem.status !== PostStatus.PENDING_REVIEW) {
      throw new ValidationError(`Cannot reject post in status ${postItem.status}`);
    }

    const errorMessage = reason ? `Rejected: ${reason}` : 'Rejected by administrator';
    const updatedPostItem = await this.transitionStatus(postId, PostStatus.REJECTED, errorMessage);
    
    logger.info(`Post ${postId} rejected: ${errorMessage}`);
    
    return updatedPostItem;
  }

  /**
   * Get posts that are ready for publishing (scheduled and due)
   */
  async getPostsReadyForPublishing(): Promise<PostItem[]> {
    const now = new Date();
    return this.postItemRepository.findScheduledBefore(now);
  }

  /**
   * Get posts pending review that are overdue for notification
   */
  async getPendingReviewNotifications(timeoutHours: number = 48): Promise<PendingReviewNotification[]> {
    const overdueItems = await this.postItemRepository.findPendingReviewOlderThan(timeoutHours);
    
    return overdueItems.map(postItem => {
      const hoursOverdue = Math.floor(
        (Date.now() - postItem.createdAt.getTime()) / (1000 * 60 * 60)
      ) - timeoutHours;
      
      return {
        postId: postItem.id,
        title: `Post ${postItem.id}`, // We don't have title in PostItem, so use ID
        hoursOverdue: Math.max(0, hoursOverdue),
        createdAt: postItem.createdAt,
        designShotId: postItem.designShotId
      };
    });
  }

  /**
   * Get posts by status with optional filtering
   */
  async getPostsByStatus(status: PostStatus): Promise<PostItem[]> {
    return this.postItemRepository.findByStatus(status);
  }

  /**
   * Get posts by multiple statuses
   */
  async getPostsByStatuses(statuses: PostStatus[]): Promise<PostItem[]> {
    return this.postItemRepository.findByStatuses(statuses);
  }

  /**
   * Get post lifecycle statistics
   */
  async getLifecycleStats(): Promise<{
    draft: number;
    pendingReview: number;
    scheduled: number;
    posted: number;
    failed: number;
    rejected: number;
  }> {
    const [draft, pendingReview, scheduled, posted, failed, rejected] = await Promise.all([
      this.postItemRepository.countByStatus(PostStatus.DRAFT),
      this.postItemRepository.countByStatus(PostStatus.PENDING_REVIEW),
      this.postItemRepository.countByStatus(PostStatus.SCHEDULED),
      this.postItemRepository.countByStatus(PostStatus.POSTED),
      this.postItemRepository.countByStatus(PostStatus.FAILED),
      this.postItemRepository.countByStatus(PostStatus.REJECTED)
    ]);

    return {
      draft,
      pendingReview,
      scheduled,
      posted,
      failed,
      rejected
    };
  }

  /**
   * Retry a failed post (reset to appropriate status based on automation mode)
   */
  async retryFailedPost(postId: string): Promise<PostItem> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    if (postItem.status !== PostStatus.FAILED) {
      throw new ValidationError(`Cannot retry post in status ${postItem.status}`);
    }

    if (postItem.retryCount >= 3) {
      throw new ValidationError('Post has exceeded maximum retry attempts');
    }

    const automationMode = await this.systemConfigRepository.getAutomationMode();
    const newStatus = automationMode === 'automatic' ? PostStatus.SCHEDULED : PostStatus.PENDING_REVIEW;
    
    // Clear error message when retrying
    const updatedPostItem = await this.postItemRepository.update(postId, {
      errorMessage: null
    });

    const finalPostItem = await this.transitionStatus(postId, newStatus);
    
    logger.info(`Post ${postId} retry initiated: ${PostStatus.FAILED} → ${newStatus} (attempt ${postItem.retryCount + 1})`);
    
    return finalPostItem;
  }

  /**
   * Update post content (caption, hashtags) - only allowed in certain statuses
   */
  async updatePostContent(
    postId: string, 
    updates: { caption?: string; hashtags?: string[] }
  ): Promise<PostItem> {
    const postItem = await this.postItemRepository.findById(postId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postId);
    }

    // Only allow content updates in certain statuses
    const allowedStatuses = [PostStatus.DRAFT, PostStatus.PENDING_REVIEW, PostStatus.SCHEDULED];
    if (!allowedStatuses.includes(postItem.status)) {
      throw new ValidationError(`Cannot update content for post in status ${postItem.status}`);
    }

    const updatedPostItem = await this.postItemRepository.update(postId, updates);
    
    logger.info(`Post ${postId} content updated`, { updates });
    
    return updatedPostItem;
  }
}

// Export singleton instance
import { postItemRepository } from '../database/repositories/post-item.repository';
import { systemConfigRepository } from '../database/repositories/system-config.repository';

export const postLifecycleService = new PostLifecycleService(
  postItemRepository,
  systemConfigRepository
);