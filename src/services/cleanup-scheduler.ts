import { addJob, createWorker, QUEUE_NAMES } from '../queue';
import { processCleanupJob, CleanupJobData } from './cleanup-processor';
import { logger } from '../utils/logger';

/**
 * Initialize cleanup job scheduling
 * Sets up daily cleanup and monitoring jobs
 */
export async function initializeCleanupScheduler(): Promise<void> {
  try {
    // Create worker for cleanup jobs
    await createWorker<CleanupJobData>(QUEUE_NAMES.CLEANUP, processCleanupJob);
    
    // Schedule daily image cleanup at 2 AM
    await addJob<CleanupJobData>(
      QUEUE_NAMES.CLEANUP,
      { type: 'image-cleanup' },
      {
        repeat: {
          pattern: '0 2 * * *', // Daily at 2 AM
        }
      }
    );

    // Schedule storage monitoring every 6 hours
    await addJob<CleanupJobData>(
      QUEUE_NAMES.CLEANUP,
      { type: 'storage-monitoring' },
      {
        repeat: {
          pattern: '0 */6 * * *', // Every 6 hours
        }
      }
    );

    logger.info('Cleanup scheduler initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize cleanup scheduler:', error);
    // Don't throw error - allow system to continue without scheduled cleanup
    logger.warn('System will continue without scheduled cleanup jobs');
  }
}

/**
 * Manually trigger image cleanup
 * Useful for testing or manual maintenance
 */
export async function triggerImageCleanup(retentionDays?: number): Promise<void> {
  try {
    const jobData: CleanupJobData = { 
      type: 'image-cleanup'
    };
    
    if (retentionDays !== undefined) {
      jobData.retentionDays = retentionDays;
    }
    
    await addJob<CleanupJobData>(
      QUEUE_NAMES.CLEANUP,
      jobData
    );
    
    logger.info('Manual image cleanup job queued', { retentionDays });
  } catch (error) {
    logger.error('Failed to queue manual image cleanup:', error);
    throw error;
  }
}

/**
 * Manually trigger storage monitoring
 * Useful for testing or manual checks
 */
export async function triggerStorageMonitoring(): Promise<void> {
  try {
    await addJob<CleanupJobData>(
      QUEUE_NAMES.CLEANUP,
      { type: 'storage-monitoring' }
    );
    
    logger.info('Manual storage monitoring job queued');
  } catch (error) {
    logger.error('Failed to queue manual storage monitoring:', error);
    throw error;
  }
}