import { Job } from 'bullmq';
import { dribbbleClient } from './dribbble-client';
import { contentFilter } from './content-filter';
import { designShotRepository } from '../database/repositories/design-shot.repository';
import { createQueue, createWorker, addJob, QUEUE_NAMES } from '../queue';
import { logger } from '../utils/logger';
import { config } from '../config';
import { IngestionJobData, DesignShot, ExternalApiError } from '../types';

export class IngestionService {
  private isInitialized = false;

  /**
   * Initialize the ingestion service with queue workers
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    // Create ingestion worker
    await createWorker<IngestionJobData>(
      QUEUE_NAMES.INGESTION,
      this.processIngestionJob.bind(this)
    );

    logger.info('Ingestion service initialized');
    this.isInitialized = true;
  }

  /**
   * Schedule daily ingestion job
   */
  async scheduleDailyIngestion(): Promise<void> {
    await this.initialize();

    const jobData = {
      id: `ingestion_${Date.now()}`,
      createdAt: new Date(),
      targetDate: new Date().toISOString().split('T')[0]!, // YYYY-MM-DD format
      maxShots: config.automation.maxShotsPerDay,
    };

    await addJob(QUEUE_NAMES.INGESTION, jobData, {
      repeat: {
        pattern: '0 9 * * *', // Daily at 9 AM
      },
    });

    logger.info('Daily ingestion job scheduled');
  }

  /**
   * Trigger immediate ingestion (for testing or manual runs)
   */
  async triggerIngestion(maxShots?: number): Promise<void> {
    await this.initialize();

    const jobData = {
      id: `ingestion_${Date.now()}`,
      createdAt: new Date(),
      targetDate: new Date().toISOString().split('T')[0]!,
      maxShots: maxShots || config.automation.maxShotsPerDay,
    };

    await addJob(QUEUE_NAMES.INGESTION, jobData);
    logger.info('Manual ingestion job triggered');
  }

  /**
   * Process ingestion job
   */
  private async processIngestionJob(job: Job<IngestionJobData>): Promise<void> {
    const { targetDate, maxShots } = job.data;
    
    logger.info(`Starting ingestion job for ${targetDate}`, {
      jobId: job.id,
      maxShots,
    });

    try {
      // Check if we already have shots for this date
      const existingShots = await designShotRepository.findByDateRange(
        new Date(targetDate),
        new Date(targetDate + 'T23:59:59.999Z')
      );

      if (existingShots.length >= maxShots) {
        logger.info(`Sufficient shots already exist for ${targetDate}: ${existingShots.length}/${maxShots}`);
        return;
      }

      // Fetch trending shots from Dribbble
      const apiResponses = await this.fetchTrendingShots();
      
      if (apiResponses.length === 0) {
        logger.warn('No shots fetched from Dribbble API');
        return;
      }

      // Process and filter shots
      const processedShots = contentFilter.processApiResponses(
        apiResponses,
        {
          dateHours: 24,
          engagementThreshold: config.automation.likesThreshold,
          aspectRatios: ['1:1', '4:5'],
        },
        maxShots
      );

      // Handle insufficient content
      const finalShots = contentFilter.handleInsufficientContent(
        processedShots,
        maxShots
      );

      if (finalShots.length === 0) {
        logger.error('No shots passed filtering criteria', {
          originalCount: apiResponses.length,
          targetDate,
        });
        return;
      }

      // Save shots to database
      const savedShots = await this.saveDesignShots(finalShots);
      
      logger.info(`Ingestion completed successfully`, {
        jobId: job.id,
        targetDate,
        fetched: apiResponses.length,
        processed: finalShots.length,
        saved: savedShots.length,
      });

      // Queue processing jobs for each saved shot
      await this.queueProcessingJobs(savedShots);

    } catch (error) {
      logger.error(`Ingestion job failed`, {
        jobId: job.id,
        targetDate,
        error: error instanceof Error ? error.message : String(error),
      });

      // Re-throw to trigger job retry
      throw error;
    }
  }

  /**
   * Fetch trending shots from Dribbble with pagination
   */
  private async fetchTrendingShots(): Promise<any[]> {
    const allShots: any[] = [];
    let page = 1;
    const perPage = 100;
    const maxPages = 3; // Limit to avoid excessive API calls

    try {
      while (page <= maxPages) {
        logger.debug(`Fetching Dribbble shots page ${page}`);
        
        const shots = await dribbbleClient.getTrendingShots(page, perPage);
        
        if (shots.length === 0) {
          logger.debug(`No more shots available at page ${page}`);
          break;
        }

        allShots.push(...shots);
        
        // If we got fewer shots than requested, we've reached the end
        if (shots.length < perPage) {
          logger.debug(`Reached end of available shots at page ${page}`);
          break;
        }

        page++;
      }

      logger.info(`Fetched ${allShots.length} total shots from ${page - 1} pages`);
      return allShots;

    } catch (error) {
      if (error instanceof ExternalApiError) {
        logger.error('Dribbble API error during ingestion:', {
          service: 'Dribbble',
          error: error.message,
        });
      }
      throw error;
    }
  }

  /**
   * Save design shots to database
   */
  private async saveDesignShots(
    shots: Array<DesignShot & { score: number }>
  ): Promise<DesignShot[]> {
    const savedShots: DesignShot[] = [];

    for (const shot of shots) {
      try {
        // Check if shot already exists
        const existing = await designShotRepository.findByDribbbleId(shot.dribbbleId);
        
        if (existing) {
          logger.debug(`Shot already exists: ${shot.dribbbleId}`);
          savedShots.push(existing);
          continue;
        }

        // Save new shot
        const saved = await designShotRepository.create({
          ...shot,
          ingestedAt: new Date(),
        });

        savedShots.push(saved);
        logger.debug(`Saved new shot: ${shot.dribbbleId}`);

      } catch (error) {
        logger.error(`Failed to save shot ${shot.dribbbleId}:`, {
          error: error instanceof Error ? error.message : String(error),
        });
        // Continue with other shots
      }
    }

    return savedShots;
  }

  /**
   * Queue processing jobs for design shots
   */
  private async queueProcessingJobs(shots: DesignShot[]): Promise<void> {
    for (const shot of shots) {
      try {
        await addJob(QUEUE_NAMES.PROCESSING, {
          designShotId: shot.id,
          automationMode: config.automation.mode,
        });

        logger.debug(`Queued processing job for shot: ${shot.id}`);
      } catch (error) {
        logger.error(`Failed to queue processing job for shot ${shot.id}:`, {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    logger.info(`Queued ${shots.length} processing jobs`);
  }

  /**
   * Get ingestion statistics
   */
  async getIngestionStats(): Promise<{
    totalShots: number;
    todayShots: number;
    lastIngestion: Date | null;
  }> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const [totalShots, todayShots, lastShot] = await Promise.all([
      designShotRepository.count(),
      designShotRepository.countByDateRange(today, tomorrow),
      designShotRepository.findLatest(1),
    ]);

    return {
      totalShots,
      todayShots,
      lastIngestion: lastShot.length > 0 && lastShot[0]?.ingestedAt ? lastShot[0].ingestedAt : null,
    };
  }
}

// Export singleton instance
export const ingestionService = new IngestionService();