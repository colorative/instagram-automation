import { getRedis } from '../queue/redis';
import { logger } from '../utils/logger';
import { systemConfigRepository } from '../database/repositories/system-config.repository';
import { postItemRepository } from '../database/repositories/post-item.repository';
import { addJob, QUEUE_NAMES, getQueueStats } from '../queue';
import { PostStatus, ProcessingJobData, PublishingJobData } from '../types';

export interface SystemCheckpoint {
  timestamp: Date;
  queueStates: {
    [queueName: string]: {
      waiting: number;
      active: number;
      completed: number;
      failed: number;
    };
  };
  postStates: {
    draft: number;
    pendingReview: number;
    scheduled: number;
    posted: number;
    failed: number;
    rejected: number;
  };
  systemConfig: {
    automationMode: 'automatic' | 'review';
    lastIngestion?: Date | undefined;
    lastPublishing?: Date | undefined;
  };
}

export interface RecoveryPlan {
  checkpointFound: boolean;
  lastCheckpoint?: SystemCheckpoint;
  recoveryActions: RecoveryAction[];
  estimatedRecoveryTime: number; // in minutes
}

export interface RecoveryAction {
  type: 'requeue-processing' | 'requeue-publishing' | 'resume-scheduling' | 'cleanup-stale';
  description: string;
  itemCount: number;
  priority: number;
}

/**
 * System recovery service for handling queue restoration and checkpoint management
 */
export class SystemRecoveryService {
  private readonly CHECKPOINT_KEY = 'system:checkpoint';
  private readonly CHECKPOINT_INTERVAL = 5 * 60 * 1000; // 5 minutes
  private checkpointTimer?: NodeJS.Timeout | undefined;

  /**
   * Initialize system recovery with periodic checkpointing
   */
  async initialize(): Promise<void> {
    try {
      // Start periodic checkpointing
      this.startPeriodicCheckpointing();
      
      // Check if we need to recover from a previous shutdown
      await this.checkForRecovery();
      
      logger.info('System recovery service initialized');
    } catch (error) {
      logger.error('Failed to initialize system recovery service:', error);
      throw error;
    }
  }

  /**
   * Start periodic checkpointing
   */
  private startPeriodicCheckpointing(): void {
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
    }

    this.checkpointTimer = setInterval(async () => {
      try {
        await this.createCheckpoint();
      } catch (error) {
        logger.error('Failed to create periodic checkpoint:', error);
      }
    }, this.CHECKPOINT_INTERVAL);

    logger.info(`Periodic checkpointing started (interval: ${this.CHECKPOINT_INTERVAL}ms)`);
  }

  /**
   * Stop periodic checkpointing
   */
  stopPeriodicCheckpointing(): void {
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = undefined;
      logger.info('Periodic checkpointing stopped');
    }
  }

  /**
   * Create a system checkpoint
   */
  async createCheckpoint(): Promise<SystemCheckpoint> {
    try {
      const redis = await getRedis();
      
      // Get queue states
      const queueStates: { [queueName: string]: any } = {};
      for (const queueName of Object.values(QUEUE_NAMES)) {
        try {
          queueStates[queueName] = await getQueueStats(queueName);
        } catch (error) {
          logger.warn(`Failed to get stats for queue ${queueName}:`, error);
          queueStates[queueName] = { waiting: 0, active: 0, completed: 0, failed: 0 };
        }
      }

      // Get post states
      const [draft, pendingReview, scheduled, posted, failed, rejected] = await Promise.all([
        postItemRepository.countByStatus(PostStatus.DRAFT),
        postItemRepository.countByStatus(PostStatus.PENDING_REVIEW),
        postItemRepository.countByStatus(PostStatus.SCHEDULED),
        postItemRepository.countByStatus(PostStatus.POSTED),
        postItemRepository.countByStatus(PostStatus.FAILED),
        postItemRepository.countByStatus(PostStatus.REJECTED)
      ]);

      const postStates = {
        draft,
        pendingReview,
        scheduled,
        posted,
        failed,
        rejected
      };

      // Get system config
      const [automationMode, lastIngestionConfig, lastPublishingConfig] = await Promise.all([
        systemConfigRepository.getAutomationMode(),
        systemConfigRepository.get('system.lastIngestion'),
        systemConfigRepository.get('system.lastPublishing')
      ]);

      const systemConfig = {
        automationMode,
        lastIngestion: lastIngestionConfig?.value?.timestamp ? new Date(lastIngestionConfig.value.timestamp as string) : undefined,
        lastPublishing: lastPublishingConfig?.value?.timestamp ? new Date(lastPublishingConfig.value.timestamp as string) : undefined
      };

      const checkpoint: SystemCheckpoint = {
        timestamp: new Date(),
        queueStates,
        postStates,
        systemConfig
      };

      // Store checkpoint in Redis
      await redis.set(this.CHECKPOINT_KEY, JSON.stringify(checkpoint), 'EX', 24 * 60 * 60); // 24 hour expiry

      logger.debug('System checkpoint created', {
        timestamp: checkpoint.timestamp,
        totalPosts: Object.values(postStates).reduce((sum, count) => sum + count, 0)
      });

      return checkpoint;

    } catch (error) {
      logger.error('Failed to create system checkpoint:', error);
      throw error;
    }
  }

  /**
   * Get the last checkpoint
   */
  async getLastCheckpoint(): Promise<SystemCheckpoint | null> {
    try {
      const redis = await getRedis();
      const checkpointData = await redis.get(this.CHECKPOINT_KEY);
      
      if (!checkpointData) {
        return null;
      }

      const checkpoint = JSON.parse(checkpointData);
      
      // Convert timestamp back to Date object
      checkpoint.timestamp = new Date(checkpoint.timestamp);
      if (checkpoint.systemConfig.lastIngestion) {
        checkpoint.systemConfig.lastIngestion = new Date(checkpoint.systemConfig.lastIngestion);
      }
      if (checkpoint.systemConfig.lastPublishing) {
        checkpoint.systemConfig.lastPublishing = new Date(checkpoint.systemConfig.lastPublishing);
      }

      return checkpoint;

    } catch (error) {
      logger.error('Failed to get last checkpoint:', error);
      return null;
    }
  }

  /**
   * Check if system needs recovery and create recovery plan
   */
  async checkForRecovery(): Promise<RecoveryPlan> {
    try {
      const lastCheckpoint = await this.getLastCheckpoint();
      
      if (!lastCheckpoint) {
        logger.info('No previous checkpoint found, assuming clean start');
        return {
          checkpointFound: false,
          recoveryActions: [],
          estimatedRecoveryTime: 0
        };
      }

      const timeSinceCheckpoint = Date.now() - lastCheckpoint.timestamp.getTime();
      const hoursAgo = timeSinceCheckpoint / (1000 * 60 * 60);

      logger.info(`Last checkpoint found from ${hoursAgo.toFixed(1)} hours ago`);

      // If checkpoint is recent (< 1 hour), probably no recovery needed
      if (hoursAgo < 1) {
        logger.info('Recent checkpoint found, no recovery needed');
        return {
          checkpointFound: true,
          lastCheckpoint,
          recoveryActions: [],
          estimatedRecoveryTime: 0
        };
      }

      // Generate recovery plan
      const recoveryActions = await this.generateRecoveryActions(lastCheckpoint);
      const estimatedRecoveryTime = this.estimateRecoveryTime(recoveryActions);

      const recoveryPlan: RecoveryPlan = {
        checkpointFound: true,
        lastCheckpoint,
        recoveryActions,
        estimatedRecoveryTime
      };

      if (recoveryActions.length > 0) {
        logger.warn(`System recovery needed: ${recoveryActions.length} actions required`, {
          estimatedTime: `${estimatedRecoveryTime} minutes`,
          actions: recoveryActions.map(a => a.type)
        });
      }

      return recoveryPlan;

    } catch (error) {
      logger.error('Failed to check for recovery:', error);
      return {
        checkpointFound: false,
        recoveryActions: [],
        estimatedRecoveryTime: 0
      };
    }
  }

  /**
   * Execute system recovery based on recovery plan
   */
  async executeRecovery(recoveryPlan: RecoveryPlan): Promise<boolean> {
    if (recoveryPlan.recoveryActions.length === 0) {
      logger.info('No recovery actions needed');
      return true;
    }

    logger.info(`Starting system recovery with ${recoveryPlan.recoveryActions.length} actions`);

    try {
      // Sort actions by priority (higher priority first)
      const sortedActions = recoveryPlan.recoveryActions.sort((a, b) => b.priority - a.priority);

      for (const action of sortedActions) {
        try {
          await this.executeRecoveryAction(action);
          logger.info(`Recovery action completed: ${action.type}`, {
            description: action.description,
            itemCount: action.itemCount
          });
        } catch (error) {
          logger.error(`Recovery action failed: ${action.type}`, {
            error: error instanceof Error ? error.message : String(error),
            description: action.description
          });
          // Continue with other actions even if one fails
        }
      }

      // Create a new checkpoint after recovery
      await this.createCheckpoint();

      logger.info('System recovery completed successfully');
      return true;

    } catch (error) {
      logger.error('System recovery failed:', error);
      return false;
    }
  }

  /**
   * Generate recovery actions based on checkpoint comparison
   */
  private async generateRecoveryActions(lastCheckpoint: SystemCheckpoint): Promise<RecoveryAction[]> {
    const actions: RecoveryAction[] = [];

    try {
      // Check for posts that might need reprocessing
      const stalePosts = await this.findStalePosts();
      
      if (stalePosts.processing.length > 0) {
        actions.push({
          type: 'requeue-processing',
          description: `Requeue ${stalePosts.processing.length} posts that were being processed`,
          itemCount: stalePosts.processing.length,
          priority: 8
        });
      }

      if (stalePosts.publishing.length > 0) {
        actions.push({
          type: 'requeue-publishing',
          description: `Requeue ${stalePosts.publishing.length} posts that were being published`,
          itemCount: stalePosts.publishing.length,
          priority: 9
        });
      }

      // Check for posts that need scheduling
      const unscheduledPosts = await this.findUnscheduledPosts();
      if (unscheduledPosts.length > 0) {
        actions.push({
          type: 'resume-scheduling',
          description: `Resume scheduling for ${unscheduledPosts.length} posts`,
          itemCount: unscheduledPosts.length,
          priority: 7
        });
      }

      // Check for cleanup needs
      const staleItems = await this.findStaleItems();
      if (staleItems > 0) {
        actions.push({
          type: 'cleanup-stale',
          description: `Clean up ${staleItems} stale items`,
          itemCount: staleItems,
          priority: 5
        });
      }

    } catch (error) {
      logger.error('Failed to generate recovery actions:', error);
    }

    return actions;
  }

  /**
   * Execute a specific recovery action
   */
  private async executeRecoveryAction(action: RecoveryAction): Promise<void> {
    switch (action.type) {
      case 'requeue-processing':
        await this.requeueProcessingJobs();
        break;
        
      case 'requeue-publishing':
        await this.requeuePublishingJobs();
        break;
        
      case 'resume-scheduling':
        await this.resumeScheduling();
        break;
        
      case 'cleanup-stale':
        await this.cleanupStaleItems();
        break;
        
      default:
        logger.warn(`Unknown recovery action type: ${action.type}`);
    }
  }

  /**
   * Find posts that might be in stale processing states
   */
  private async findStalePosts(): Promise<{
    processing: string[];
    publishing: string[];
  }> {
    try {
      // Find posts that have been in processing states for too long
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      
      const stalePosts = await postItemRepository.findByUpdatedBefore(oneHourAgo);
      
      const processing = stalePosts
        .filter((post: any) => post.status === PostStatus.DRAFT)
        .map((post: any) => post.id);
        
      const publishing = stalePosts
        .filter((post: any) => post.status === PostStatus.SCHEDULED && post.scheduledAt && post.scheduledAt < new Date())
        .map((post: any) => post.id);

      return { processing, publishing };

    } catch (error) {
      logger.error('Failed to find stale posts:', error);
      return { processing: [], publishing: [] };
    }
  }

  /**
   * Find posts that need scheduling
   */
  private async findUnscheduledPosts(): Promise<string[]> {
    try {
      const automationMode = await systemConfigRepository.getAutomationMode();
      
      if (automationMode === 'review') {
        // In review mode, only schedule approved posts
        return [];
      }

      // Find draft posts that should be scheduled
      const draftPosts = await postItemRepository.findByStatus(PostStatus.DRAFT);
      return draftPosts.map((post: any) => post.id);

    } catch (error) {
      logger.error('Failed to find unscheduled posts:', error);
      return [];
    }
  }

  /**
   * Find stale items that need cleanup
   */
  private async findStaleItems(): Promise<number> {
    try {
      // This is a placeholder - would implement actual stale item detection
      return 0;
    } catch (error) {
      logger.error('Failed to find stale items:', error);
      return 0;
    }
  }

  /**
   * Requeue processing jobs for stale posts
   */
  private async requeueProcessingJobs(): Promise<void> {
    const stalePosts = await this.findStalePosts();
    const automationMode = await systemConfigRepository.getAutomationMode();
    
    for (const postId of stalePosts.processing) {
      try {
        // Get the post to find the design shot ID
        const post = await postItemRepository.findById(postId);
        if (post) {
          const jobData: ProcessingJobData = {
            designShotId: post.designShotId,
            automationMode
          };
          
          await addJob(QUEUE_NAMES.PROCESSING, jobData, { priority: 5 });
        }
      } catch (error) {
        logger.error(`Failed to requeue processing job for post ${postId}:`, error);
      }
    }
  }

  /**
   * Requeue publishing jobs for stale posts
   */
  private async requeuePublishingJobs(): Promise<void> {
    const stalePosts = await this.findStalePosts();
    
    for (const postId of stalePosts.publishing) {
      try {
        const post = await postItemRepository.findById(postId);
        if (post && post.scheduledAt) {
          const jobData: PublishingJobData = {
            postItemId: postId,
            scheduledAt: post.scheduledAt
          };
          
          await addJob(QUEUE_NAMES.PUBLISHING, jobData, { priority: 8 });
        }
      } catch (error) {
        logger.error(`Failed to requeue publishing job for post ${postId}:`, error);
      }
    }
  }

  /**
   * Resume scheduling for unscheduled posts
   */
  private async resumeScheduling(): Promise<void> {
    const unscheduledPosts = await this.findUnscheduledPosts();
    
    // This would integrate with the scheduling service
    logger.info(`Would resume scheduling for ${unscheduledPosts.length} posts`);
  }

  /**
   * Clean up stale items
   */
  private async cleanupStaleItems(): Promise<void> {
    // This would implement actual cleanup logic
    logger.info('Cleaning up stale items');
  }

  /**
   * Estimate recovery time based on actions
   */
  private estimateRecoveryTime(actions: RecoveryAction[]): number {
    let totalTime = 0;
    
    for (const action of actions) {
      switch (action.type) {
        case 'requeue-processing':
          totalTime += action.itemCount * 0.5; // 30 seconds per item
          break;
        case 'requeue-publishing':
          totalTime += action.itemCount * 0.25; // 15 seconds per item
          break;
        case 'resume-scheduling':
          totalTime += action.itemCount * 0.1; // 6 seconds per item
          break;
        case 'cleanup-stale':
          totalTime += Math.max(action.itemCount * 0.05, 1); // 3 seconds per item, min 1 minute
          break;
      }
    }
    
    return Math.ceil(totalTime);
  }

  /**
   * Prevent duplicate job processing by checking job deduplication
   */
  async preventDuplicateProcessing(jobType: string, identifier: string): Promise<boolean> {
    try {
      const redis = await getRedis();
      const key = `dedup:${jobType}:${identifier}`;
      
      // Try to set the key with expiration (5 minutes)
      const result = await redis.set(key, Date.now().toString(), 'EX', 300, 'NX');
      
      if (result === 'OK') {
        // Key was set, no duplicate
        return false;
      } else {
        // Key already exists, this is a duplicate
        logger.warn(`Duplicate job detected: ${jobType}:${identifier}`);
        return true;
      }
      
    } catch (error) {
      logger.error('Failed to check job deduplication:', error);
      // If deduplication check fails, allow the job to proceed
      return false;
    }
  }

  /**
   * Clear deduplication key after job completion
   */
  async clearDeduplicationKey(jobType: string, identifier: string): Promise<void> {
    try {
      const redis = await getRedis();
      const key = `dedup:${jobType}:${identifier}`;
      await redis.del(key);
    } catch (error) {
      logger.error('Failed to clear deduplication key:', error);
    }
  }

  /**
   * Shutdown the recovery service
   */
  async shutdown(): Promise<void> {
    this.stopPeriodicCheckpointing();
    
    // Create final checkpoint before shutdown
    try {
      await this.createCheckpoint();
      logger.info('Final checkpoint created before shutdown');
    } catch (error) {
      logger.error('Failed to create final checkpoint:', error);
    }
  }
}

// Export singleton instance
export const systemRecoveryService = new SystemRecoveryService();