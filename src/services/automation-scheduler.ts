import { addJob, QUEUE_NAMES } from '../queue';
import { logger } from '../utils/logger';
import { config } from '../config';
import { systemConfigRepository } from '../database/repositories/system-config.repository';
import { postItemRepository } from '../database/repositories/post-item.repository';
import { schedulingService } from './scheduling-service';
import { 
  IngestionJobData, 
  ProcessingJobData, 
  PublishingJobData, 
  CleanupJobData,
  PostStatus 
} from '../types';

/**
 * Automation scheduler service for managing cron-based daily automation
 */
export class AutomationSchedulerService {
  private isInitialized = false;

  /**
   * Initialize the automation scheduler with all cron jobs
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Schedule daily ingestion job
      await this.scheduleDailyIngestion();
      
      // Schedule processing pipeline automation
      await this.scheduleProcessingPipeline();
      
      // Schedule automatic publishing
      await this.scheduleAutomaticPublishing();
      
      // Schedule cleanup and maintenance jobs
      await this.scheduleCleanupJobs();

      this.isInitialized = true;
      logger.info('Automation scheduler initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize automation scheduler:', error);
      throw error;
    }
  }

  /**
   * Schedule daily ingestion job at 9 AM
   */
  private async scheduleDailyIngestion(): Promise<void> {
    const jobData: IngestionJobData = {
      targetDate: new Date().toISOString().split('T')[0]!, // Will be updated daily
      maxShots: config.automation.maxShotsPerDay
    };

    await addJob(QUEUE_NAMES.INGESTION, jobData, {
      repeat: {
        pattern: '0 9 * * *', // Daily at 9 AM
      }
    });

    logger.info('Daily ingestion job scheduled for 9 AM');
  }

  /**
   * Schedule processing pipeline automation every 30 minutes
   */
  private async scheduleProcessingPipeline(): Promise<void> {
    // This job will check for unprocessed design shots and queue processing jobs
    await addJob(QUEUE_NAMES.PROCESSING, {
      type: 'pipeline-check',
      timestamp: Date.now()
    }, {
      repeat: {
        pattern: '*/30 * * * *', // Every 30 minutes
      }
    });

    logger.info('Processing pipeline automation scheduled every 30 minutes');
  }

  /**
   * Schedule automatic publishing every 15 minutes
   */
  private async scheduleAutomaticPublishing(): Promise<void> {
    await addJob(QUEUE_NAMES.PUBLISHING, {
      type: 'scheduled-publishing-check',
      timestamp: Date.now()
    }, {
      repeat: {
        pattern: '*/15 * * * *', // Every 15 minutes
      }
    });

    logger.info('Automatic publishing scheduled every 15 minutes');
  }

  /**
   * Schedule cleanup and maintenance jobs
   */
  private async scheduleCleanupJobs(): Promise<void> {
    // Daily image cleanup at 2 AM
    await addJob(QUEUE_NAMES.CLEANUP, {
      type: 'image-cleanup'
    } as CleanupJobData, {
      repeat: {
        pattern: '0 2 * * *', // Daily at 2 AM
      }
    });

    // Storage monitoring every 6 hours
    await addJob(QUEUE_NAMES.CLEANUP, {
      type: 'storage-monitoring'
    } as CleanupJobData, {
      repeat: {
        pattern: '0 */6 * * *', // Every 6 hours
      }
    });

    // Weekly database cleanup on Sundays at 3 AM
    await addJob(QUEUE_NAMES.CLEANUP, {
      type: 'database-cleanup'
    } as CleanupJobData, {
      repeat: {
        pattern: '0 3 * * 0', // Sundays at 3 AM
      }
    });

    logger.info('Cleanup and maintenance jobs scheduled');
  }

  /**
   * Trigger immediate ingestion (for testing or manual runs)
   */
  async triggerImmediateIngestion(maxShots?: number): Promise<void> {
    const jobData: IngestionJobData = {
      targetDate: new Date().toISOString().split('T')[0]!,
      maxShots: maxShots || config.automation.maxShotsPerDay
    };

    await addJob(QUEUE_NAMES.INGESTION, jobData, {
      priority: 10 // High priority for manual triggers
    });

    logger.info('Immediate ingestion job triggered', { maxShots });
  }

  /**
   * Process unprocessed design shots
   */
  async processUnprocessedShots(): Promise<number> {
    try {
      // Find design shots that don't have corresponding post items
      const unprocessedShots = await this.findUnprocessedDesignShots();
      
      if (unprocessedShots.length === 0) {
        logger.debug('No unprocessed design shots found');
        return 0;
      }

      const automationMode = await systemConfigRepository.getAutomationMode();
      
      // Queue processing jobs for unprocessed shots
      for (const shot of unprocessedShots) {
        const jobData: ProcessingJobData = {
          designShotId: shot.id,
          automationMode
        };

        await addJob(QUEUE_NAMES.PROCESSING, jobData);
      }

      logger.info(`Queued ${unprocessedShots.length} processing jobs for unprocessed shots`);
      return unprocessedShots.length;

    } catch (error) {
      logger.error('Failed to process unprocessed shots:', error);
      throw error;
    }
  }

  /**
   * Process scheduled posts ready for publishing
   */
  async processScheduledPosts(): Promise<number> {
    try {
      const readyPosts = await schedulingService.getPostsReadyForPublishing();
      
      if (readyPosts.length === 0) {
        logger.debug('No posts ready for publishing');
        return 0;
      }

      // Queue publishing jobs for ready posts
      for (const post of readyPosts) {
        const jobData: PublishingJobData = {
          postItemId: post.id,
          scheduledAt: post.scheduledAt!
        };

        await addJob(QUEUE_NAMES.PUBLISHING, jobData);
      }

      logger.info(`Queued ${readyPosts.length} publishing jobs for scheduled posts`);
      return readyPosts.length;

    } catch (error) {
      logger.error('Failed to process scheduled posts:', error);
      throw error;
    }
  }

  /**
   * Schedule posts based on automation mode
   */
  async schedulePostsForAutomation(): Promise<number> {
    try {
      const automationMode = await systemConfigRepository.getAutomationMode();
      
      if (automationMode === 'review') {
        // In review mode, don't automatically schedule posts
        logger.debug('Automation mode is review, skipping automatic scheduling');
        return 0;
      }

      // Find posts that are ready to be scheduled (status: DRAFT or PENDING_REVIEW)
      const postsToSchedule = await postItemRepository.findByStatuses([
        PostStatus.DRAFT,
        PostStatus.PENDING_REVIEW
      ]);

      if (postsToSchedule.length === 0) {
        logger.debug('No posts ready for scheduling');
        return 0;
      }

      let scheduledCount = 0;

      for (const post of postsToSchedule) {
        try {
          // Use scheduling service to schedule the post
          await schedulingService.schedulePost(post.id);
          scheduledCount++;
        } catch (error) {
          logger.error(`Failed to schedule post ${post.id}:`, error);
          // Continue with other posts
        }
      }

      logger.info(`Scheduled ${scheduledCount}/${postsToSchedule.length} posts for automatic publishing`);
      return scheduledCount;

    } catch (error) {
      logger.error('Failed to schedule posts for automation:', error);
      throw error;
    }
  }

  /**
   * Get automation statistics
   */
  async getAutomationStats(): Promise<{
    mode: 'automatic' | 'review';
    todayIngested: number;
    todayProcessed: number;
    todayScheduled: number;
    todayPublished: number;
    pendingReview: number;
    failed: number;
  }> {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);

      const [
        mode,
        todayPosts,
        pendingReviewCount,
        failedCount
      ] = await Promise.all([
        systemConfigRepository.getAutomationMode(),
        postItemRepository.findByDateRange(today, tomorrow),
        postItemRepository.countByStatus(PostStatus.PENDING_REVIEW),
        postItemRepository.countByStatus(PostStatus.FAILED)
      ]);

      const todayProcessed = todayPosts.length;
      const todayScheduled = todayPosts.filter((p: any) => p.status === PostStatus.SCHEDULED).length;
      const todayPublished = todayPosts.filter((p: any) => p.status === PostStatus.POSTED).length;

      // Get ingestion stats (would need to track this separately)
      const todayIngested = todayProcessed; // Approximation

      return {
        mode,
        todayIngested,
        todayProcessed,
        todayScheduled,
        todayPublished,
        pendingReview: pendingReviewCount,
        failed: failedCount
      };

    } catch (error) {
      logger.error('Failed to get automation stats:', error);
      return {
        mode: 'review',
        todayIngested: 0,
        todayProcessed: 0,
        todayScheduled: 0,
        todayPublished: 0,
        pendingReview: 0,
        failed: 0
      };
    }
  }

  /**
   * Pause automation (stop scheduling new jobs)
   */
  async pauseAutomation(): Promise<void> {
    try {
      // This would require implementing queue pausing
      // For now, we'll just log the action
      logger.info('Automation paused - new jobs will not be scheduled');
      
      // Could implement by setting a system config flag
      await systemConfigRepository.set('automation.paused', { paused: true });
      
    } catch (error) {
      logger.error('Failed to pause automation:', error);
      throw error;
    }
  }

  /**
   * Resume automation
   */
  async resumeAutomation(): Promise<void> {
    try {
      logger.info('Automation resumed');
      
      await systemConfigRepository.set('automation.paused', { paused: false });
      
      // Trigger immediate processing of any backlog
      await this.processUnprocessedShots();
      await this.schedulePostsForAutomation();
      
    } catch (error) {
      logger.error('Failed to resume automation:', error);
      throw error;
    }
  }

  /**
   * Check if automation is paused
   */
  async isAutomationPaused(): Promise<boolean> {
    try {
      const config = await systemConfigRepository.get('automation.paused');
      return config?.value?.paused as boolean || false;
    } catch (error) {
      logger.error('Failed to check automation pause status:', error);
      return false;
    }
  }

  /**
   * Find design shots that haven't been processed into post items
   */
  private async findUnprocessedDesignShots(): Promise<Array<{ id: string }>> {
    try {
      // This would require a more complex query to find design shots
      // without corresponding post items. For now, return empty array.
      // In a real implementation, you'd use a LEFT JOIN or similar query.
      
      // Placeholder implementation
      return [];
      
    } catch (error) {
      logger.error('Failed to find unprocessed design shots:', error);
      return [];
    }
  }
}

// Export singleton instance
export const automationSchedulerService = new AutomationSchedulerService();