import { Job } from 'bullmq';
import { imageCleanupService } from './image-cleanup';
import { logger } from '../utils/logger';

export interface CleanupJobData {
  type: 'image-cleanup' | 'storage-monitoring' | 'database-cleanup';
  retentionDays?: number;
}

/**
 * Process cleanup jobs from the queue
 */
export async function processCleanupJob(job: Job<CleanupJobData>): Promise<void> {
  const { type, retentionDays } = job.data;
  
  logger.info(`Processing cleanup job: ${type}`, { jobId: job.id, type, retentionDays });

  try {
    switch (type) {
      case 'image-cleanup':
        await processImageCleanup(retentionDays);
        break;
      
      case 'storage-monitoring':
        await processStorageMonitoring();
        break;
      
      default:
        throw new Error(`Unknown cleanup job type: ${type}`);
    }

    logger.info(`Cleanup job completed successfully: ${type}`, { jobId: job.id });
  } catch (error) {
    logger.error(`Cleanup job failed: ${type}`, { 
      jobId: job.id, 
      error: error instanceof Error ? error.message : String(error) 
    });
    throw error; // Re-throw to mark job as failed
  }
}

/**
 * Process image cleanup job
 */
async function processImageCleanup(retentionDays?: number): Promise<void> {
  const cleanupService = retentionDays 
    ? new (await import('./image-cleanup')).ImageCleanupService(undefined, retentionDays)
    : imageCleanupService;

  const result = await cleanupService.cleanupOldImages();
  
  logger.info('Image cleanup completed', {
    filesRemoved: result.filesRemoved,
    bytesFreed: result.bytesFreed,
    directoriesRemoved: result.directoriesRemoved,
    errorCount: result.errors.length
  });

  // Log errors if any occurred
  if (result.errors.length > 0) {
    logger.warn('Image cleanup completed with errors', { errors: result.errors });
  }

  // Alert if no files were cleaned but we expected some
  if (result.filesRemoved === 0) {
    logger.info('No old images found to clean up');
  }
}

/**
 * Process storage monitoring job
 */
async function processStorageMonitoring(): Promise<void> {
  const stats = await imageCleanupService.getStorageStats();
  
  logger.info('Storage monitoring completed', {
    totalFiles: stats.totalFiles,
    totalSizeMB: (stats.totalSizeBytes / (1024 * 1024)).toFixed(2),
    directoriesScanned: stats.directoriesScanned,
    oldestFile: stats.oldestFileDate?.toISOString(),
    newestFile: stats.newestFileDate?.toISOString()
  });

  // Check for alerts
  await imageCleanupService.checkStorageAlerts();
}