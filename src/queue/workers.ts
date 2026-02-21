import { Job } from 'bullmq';
import { logger } from '../utils/logger';
import { createWorker, QUEUE_NAMES } from './index';
import { ingestionService } from '../services/ingestion-service';
import { postLifecycleService } from '../services/post-lifecycle';
import { publishingService } from '../services/publishing-service';
import { processCleanupJob } from '../services/cleanup-processor';
import { imageProcessingService } from '../services/image-processing';
import { aiCaptionService } from '../services/ai-caption-service';
import { designShotRepository } from '../database/repositories/design-shot.repository';
import { postItemRepository } from '../database/repositories/post-item.repository';
import { 
  IngestionJobData, 
  ProcessingJobData, 
  PublishingJobData, 
  CleanupJobData,
  PostStatus,
  ValidationError,
  NotFoundError
} from '../types';

/**
 * Initialize all job workers
 */
export async function initializeWorkers(): Promise<void> {
  logger.info('Initializing job workers...');

  try {
    // Initialize ingestion worker
    await createWorker<IngestionJobData>(
      QUEUE_NAMES.INGESTION,
      processIngestionJob
    );

    // Initialize processing worker
    await createWorker<ProcessingJobData>(
      QUEUE_NAMES.PROCESSING,
      processProcessingJob
    );

    // Initialize publishing worker
    await createWorker<PublishingJobData>(
      QUEUE_NAMES.PUBLISHING,
      processPublishingJob
    );

    // Initialize cleanup worker
    await createWorker<CleanupJobData>(
      QUEUE_NAMES.CLEANUP,
      processCleanupJob
    );

    logger.info('All job workers initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize job workers:', error);
    // Don't throw error - allow system to continue without queue workers
    logger.warn('System will continue without background job processing');
  }
}

/**
 * Process ingestion jobs
 */
async function processIngestionJob(job: Job<IngestionJobData>): Promise<void> {
  const { targetDate, maxShots } = job.data;
  
  logger.info(`Processing ingestion job ${job.id}`, {
    targetDate,
    maxShots,
    jobId: job.id
  });

  try {
    // Update job progress
    await job.updateProgress(10);

    // Check if we already have sufficient shots for this date
    const startDate = new Date(targetDate);
    const endDate = new Date(targetDate + 'T23:59:59.999Z');
    
    const existingShots = await designShotRepository.findByDateRange(startDate, endDate);
    
    if (existingShots.length >= maxShots) {
      logger.info(`Sufficient shots already exist for ${targetDate}: ${existingShots.length}/${maxShots}`);
      await job.updateProgress(100);
      return;
    }

    await job.updateProgress(20);

    // Trigger ingestion service
    await ingestionService.triggerIngestion(maxShots);
    
    await job.updateProgress(100);
    
    logger.info(`Ingestion job ${job.id} completed successfully`);
  } catch (error) {
    logger.error(`Ingestion job ${job.id} failed:`, {
      error: error instanceof Error ? error.message : String(error),
      targetDate,
      maxShots
    });
    throw error;
  }
}

/**
 * Process processing jobs (image download, caption generation, etc.)
 */
async function processProcessingJob(job: Job<ProcessingJobData>): Promise<void> {
  const { designShotId, automationMode } = job.data;
  
  logger.info(`Processing job ${job.id} for design shot ${designShotId}`, {
    designShotId,
    automationMode,
    jobId: job.id
  });

  try {
    await job.updateProgress(10);

    // Get the design shot
    const designShot = await designShotRepository.findById(designShotId);
    if (!designShot) {
      throw new NotFoundError('DesignShot', designShotId);
    }

    await job.updateProgress(20);

    // Download and process image
    logger.debug(`Downloading image for design shot ${designShotId}`);
    const localImagePath = await imageProcessingService.downloadImage(
      designShot.imageUrl
    );

    await job.updateProgress(40);

    // Generate caption with AI
    logger.debug(`Generating caption for design shot ${designShotId}`);
    const captionResult = await aiCaptionService.generateCaption(designShot);

    await job.updateProgress(60);

    // Extract caption and hashtags
    const caption = captionResult.caption;
    const hashtags = captionResult.hashtags;

    await job.updateProgress(70);

    // Calculate score (should already be calculated, but ensure it's available)
    const score = (designShot.likes * 0.6) + (designShot.views * 0.3) + (designShot.comments * 0.1);

    // Create post item
    const postItem = await postItemRepository.create({
      designShotId: designShot.id,
      status: PostStatus.DRAFT,
      score,
      caption,
      hashtags,
      localImagePath,
      scheduledAt: null,
      publishedAt: null,
      instagramPostId: null,
      errorMessage: null,
      retryCount: 0
    });

    await job.updateProgress(80);

    // Process for automation (transition to appropriate status)
    await postLifecycleService.processPostForAutomation(postItem.id, { automationMode });

    await job.updateProgress(100);
    
    logger.info(`Processing job ${job.id} completed successfully`, {
      designShotId,
      postItemId: postItem.id,
      automationMode
    });

  } catch (error) {
    logger.error(`Processing job ${job.id} failed:`, {
      error: error instanceof Error ? error.message : String(error),
      designShotId,
      automationMode
    });
    throw error;
  }
}

/**
 * Process publishing jobs
 */
async function processPublishingJob(job: Job<PublishingJobData>): Promise<void> {
  const { postItemId, scheduledAt } = job.data;
  
  logger.info(`Processing publishing job ${job.id} for post ${postItemId}`, {
    postItemId,
    scheduledAt,
    jobId: job.id
  });

  try {
    await job.updateProgress(10);

    // Check if it's time to publish
    const now = new Date();
    const scheduleTime = new Date(scheduledAt);
    
    if (scheduleTime > now) {
      // Not yet time to publish, reschedule
      const delay = scheduleTime.getTime() - now.getTime();
      logger.info(`Post ${postItemId} not ready for publishing, rescheduling`, {
        scheduledAt: scheduleTime.toISOString(),
        currentTime: now.toISOString(),
        delayMs: delay
      });
      
      // Re-add job with delay
      await job.moveToDelayed(delay);
      return;
    }

    await job.updateProgress(30);

    // Get the post item
    const postItem = await postItemRepository.findById(postItemId);
    if (!postItem) {
      throw new NotFoundError('PostItem', postItemId);
    }

    // Validate post is ready for publishing
    if (postItem.status !== PostStatus.SCHEDULED) {
      throw new ValidationError(`Post ${postItemId} is not scheduled for publishing (status: ${postItem.status})`);
    }

    await job.updateProgress(50);

    // Publish the post
    const result = await publishingService.publishPost(postItemId);

    await job.updateProgress(100);

    if (result.success) {
      logger.info(`Publishing job ${job.id} completed successfully`, {
        postItemId,
        instagramPostId: result.instagramPostId,
        retryCount: result.retryCount
      });
    } else {
      throw new Error(`Publishing failed: ${result.error}`);
    }

  } catch (error) {
    logger.error(`Publishing job ${job.id} failed:`, {
      error: error instanceof Error ? error.message : String(error),
      postItemId,
      scheduledAt
    });
    throw error;
  }
}

/**
 * Get worker statistics
 */
export async function getWorkerStats(): Promise<{
  [queueName: string]: {
    waiting: number;
    active: number;
    completed: number;
    failed: number;
  };
}> {
  const stats: { [queueName: string]: any } = {};
  
  for (const queueName of Object.values(QUEUE_NAMES)) {
    try {
      const queueStats = await getQueueStats(queueName);
      stats[queueName] = queueStats;
    } catch (error) {
      logger.error(`Failed to get stats for queue ${queueName}:`, error);
      stats[queueName] = {
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  
  return stats;
}

// Import getQueueStats from the main queue module
import { getQueueStats } from './index';