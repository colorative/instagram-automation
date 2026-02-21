import { PostStatus } from '../types';
import { SystemConfigRepository } from '../database/repositories/system-config.repository';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { logger } from '../utils/logger';

export interface AutomationModeConfig {
  mode: 'automatic' | 'review';
  engagementThreshold: number;
  maxPostsPerDay: number;
  minSpacingHours: number;
  postingWindows: Array<{ start: number; end: number }>;
  pendingReviewTimeoutHours: number;
}

export interface ModeTransitionResult {
  previousMode: 'automatic' | 'review';
  newMode: 'automatic' | 'review';
  affectedNewPosts: number;
  timestamp: Date;
}

export interface PendingReviewAlert {
  postId: string;
  title: string;
  hoursOverdue: number;
  createdAt: Date;
}

export class AutomationModeService {
  constructor(
    private systemConfigRepository: SystemConfigRepository,
    private postItemRepository: PostItemRepository
  ) {}

  /**
   * Get current automation mode configuration
   */
  async getCurrentConfig(): Promise<AutomationModeConfig> {
    const [
      mode,
      engagementThreshold,
      maxPostsPerDay,
      minSpacingHours,
      postingWindows
    ] = await Promise.all([
      this.systemConfigRepository.getAutomationMode(),
      this.systemConfigRepository.getEngagementThreshold(),
      this.systemConfigRepository.getMaxPostsPerDay(),
      this.systemConfigRepository.getMinSpacingHours(),
      this.systemConfigRepository.getPostingWindows()
    ]);

    return {
      mode,
      engagementThreshold,
      maxPostsPerDay,
      minSpacingHours,
      postingWindows,
      pendingReviewTimeoutHours: 48 // Fixed timeout as per requirements
    };
  }

  /**
   * Switch automation mode - affects only new posts
   */
  async switchMode(newMode: 'automatic' | 'review'): Promise<ModeTransitionResult> {
    const currentMode = await this.systemConfigRepository.getAutomationMode();
    
    if (currentMode === newMode) {
      logger.info(`Automation mode is already set to ${newMode}`);
      return {
        previousMode: currentMode,
        newMode,
        affectedNewPosts: 0,
        timestamp: new Date()
      };
    }

    // Update the mode in system configuration
    await this.systemConfigRepository.setAutomationMode(newMode);
    
    // Count posts that will be affected (only new posts, not existing ones)
    // This is informational - existing posts maintain their current status
    const draftPosts = await this.postItemRepository.countByStatus(PostStatus.DRAFT);
    
    logger.info(`Automation mode switched from ${currentMode} to ${newMode}`, {
      previousMode: currentMode,
      newMode,
      draftPostsAffected: draftPosts,
      timestamp: new Date().toISOString()
    });

    return {
      previousMode: currentMode,
      newMode,
      affectedNewPosts: draftPosts,
      timestamp: new Date()
    };
  }

  /**
   * Update automation configuration
   */
  async updateConfig(config: Partial<AutomationModeConfig>): Promise<AutomationModeConfig> {
    const updates: Array<Promise<any>> = [];

    if (config.mode !== undefined) {
      updates.push(this.systemConfigRepository.setAutomationMode(config.mode));
    }

    if (config.engagementThreshold !== undefined) {
      updates.push(this.systemConfigRepository.setEngagementThreshold(config.engagementThreshold));
    }

    if (config.maxPostsPerDay !== undefined) {
      updates.push(this.systemConfigRepository.setMaxPostsPerDay(config.maxPostsPerDay));
    }

    if (config.minSpacingHours !== undefined) {
      updates.push(this.systemConfigRepository.setMinSpacingHours(config.minSpacingHours));
    }

    if (config.postingWindows !== undefined) {
      updates.push(this.systemConfigRepository.setPostingWindows(config.postingWindows));
    }

    // Execute all updates
    await Promise.all(updates);

    logger.info('Automation configuration updated', { config });

    // Return the updated configuration
    return this.getCurrentConfig();
  }

  /**
   * Get posts pending review with timeout notifications
   */
  async getPendingReviewAlerts(): Promise<PendingReviewAlert[]> {
    const timeoutHours = 48; // As per requirements
    const overdueItems = await this.postItemRepository.findPendingReviewOlderThan(timeoutHours);
    
    return overdueItems.map(postItem => {
      const hoursOverdue = Math.floor(
        (Date.now() - postItem.createdAt.getTime()) / (1000 * 60 * 60)
      ) - timeoutHours;
      
      return {
        postId: postItem.id,
        title: postItem.caption.substring(0, 50) + (postItem.caption.length > 50 ? '...' : ''),
        hoursOverdue: Math.max(0, hoursOverdue),
        createdAt: postItem.createdAt
      };
    });
  }

  /**
   * Check if automation mode allows automatic processing
   */
  async isAutomaticMode(): Promise<boolean> {
    const mode = await this.systemConfigRepository.getAutomationMode();
    return mode === 'automatic';
  }

  /**
   * Check if automation mode requires review
   */
  async isReviewMode(): Promise<boolean> {
    const mode = await this.systemConfigRepository.getAutomationMode();
    return mode === 'review';
  }

  /**
   * Get automation mode statistics
   */
  async getModeStatistics(): Promise<{
    currentMode: 'automatic' | 'review';
    pendingReviewCount: number;
    scheduledCount: number;
    overdueReviewCount: number;
    averageReviewTimeHours: number;
  }> {
    const currentMode = await this.systemConfigRepository.getAutomationMode();
    
    const [pendingReviewPosts, scheduledPosts, overduePosts] = await Promise.all([
      this.postItemRepository.findByStatus(PostStatus.PENDING_REVIEW),
      this.postItemRepository.findByStatus(PostStatus.SCHEDULED),
      this.postItemRepository.findPendingReviewOlderThan(48)
    ]);

    // Calculate average review time for posts that moved from pending_review to scheduled
    let averageReviewTimeHours = 0;
    if (pendingReviewPosts.length > 0) {
      const totalReviewTime = pendingReviewPosts.reduce((sum, post) => {
        const reviewTime = Date.now() - post.createdAt.getTime();
        return sum + reviewTime;
      }, 0);
      
      averageReviewTimeHours = totalReviewTime / (pendingReviewPosts.length * 1000 * 60 * 60);
    }

    return {
      currentMode,
      pendingReviewCount: pendingReviewPosts.length,
      scheduledCount: scheduledPosts.length,
      overdueReviewCount: overduePosts.length,
      averageReviewTimeHours: Math.round(averageReviewTimeHours * 100) / 100
    };
  }

  /**
   * Validate posting window configuration
   */
  validatePostingWindows(windows: Array<{ start: number; end: number }>): void {
    for (const window of windows) {
      if (window.start < 0 || window.start > 23 || window.end < 0 || window.end > 23) {
        throw new Error('Posting window hours must be between 0 and 23');
      }
      if (window.start >= window.end) {
        throw new Error('Posting window start must be before end');
      }
    }

    // Check for overlapping windows
    const sortedWindows = [...windows].sort((a, b) => a.start - b.start);
    for (let i = 0; i < sortedWindows.length - 1; i++) {
      const current = sortedWindows[i];
      const next = sortedWindows[i + 1];
      
      if (current && next && current.end > next.start) {
        throw new Error('Posting windows cannot overlap');
      }
    }
  }

  /**
   * Get recommended automation mode based on system load
   */
  async getRecommendedMode(): Promise<{
    recommendedMode: 'automatic' | 'review';
    reason: string;
    confidence: number;
  }> {
    const stats = await this.getModeStatistics();
    
    // Simple heuristic: if there are many overdue reviews, recommend automatic mode
    if (stats.overdueReviewCount > 5) {
      return {
        recommendedMode: 'automatic',
        reason: 'High number of overdue reviews suggests review bottleneck',
        confidence: 0.8
      };
    }
    
    // If average review time is very fast, review mode is working well
    if (stats.averageReviewTimeHours < 2 && stats.pendingReviewCount < 10) {
      return {
        recommendedMode: 'review',
        reason: 'Fast review times indicate effective manual oversight',
        confidence: 0.7
      };
    }
    
    // Default recommendation based on current performance
    return {
      recommendedMode: stats.currentMode,
      reason: 'Current mode appears to be working adequately',
      confidence: 0.5
    };
  }

  /**
   * Bulk approve posts in pending review (emergency function)
   */
  async bulkApprovePendingReview(maxCount: number = 10): Promise<{
    approvedCount: number;
    postIds: string[];
  }> {
    const pendingPosts = await this.postItemRepository.findByStatus(PostStatus.PENDING_REVIEW);
    const postsToApprove = pendingPosts.slice(0, maxCount);
    
    const approvedIds: string[] = [];
    
    for (const post of postsToApprove) {
      try {
        await this.postItemRepository.updateStatus(post.id, PostStatus.SCHEDULED);
        approvedIds.push(post.id);
        logger.info(`Bulk approved post ${post.id}`);
      } catch (error) {
        logger.error(`Failed to bulk approve post ${post.id}:`, error);
      }
    }

    logger.info(`Bulk approved ${approvedIds.length} posts out of ${postsToApprove.length} attempted`);

    return {
      approvedCount: approvedIds.length,
      postIds: approvedIds
    };
  }
}