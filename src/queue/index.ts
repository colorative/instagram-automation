import { Queue, Worker, Job } from 'bullmq';
import { getRedis } from './redis';
import { logger } from '../utils/logger';

// Job type definitions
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
  type: 'image-cleanup' | 'storage-monitoring';
  retentionDays?: number;
}

export type JobData = IngestionJobData | ProcessingJobData | PublishingJobData | CleanupJobData;

// Queue names
export const QUEUE_NAMES = {
  INGESTION: 'ingestion',
  PROCESSING: 'processing',
  PUBLISHING: 'publishing',
  CLEANUP: 'cleanup',
  DEAD_LETTER: 'dead-letter',
} as const;

// Queue instances
let queues: Map<string, Queue> = new Map();
let workers: Map<string, Worker> = new Map();

export async function createQueue(name: string): Promise<Queue> {
  if (queues.has(name)) {
    return queues.get(name)!;
  }

  const redis = await getRedis();
  const queue = new Queue(name, {
    connection: redis,
    defaultJobOptions: {
      removeOnComplete: 100,
      removeOnFail: 50,
      attempts: 3,
      backoff: {
        type: 'exponential',
        delay: 2000,
      },
    },
  });

  // Set up dead letter queue handling
  queue.on('failed' as any, async (job: Job | undefined, err: Error) => {
    if (job && job.attemptsMade >= (job.opts.attempts || 3)) {
      logger.error(`Job ${job.id} in queue '${name}' moved to dead letter queue after ${job.attemptsMade} attempts`, {
        jobId: job.id,
        jobName: job.name,
        error: err.message,
        data: job.data
      });
      
      // Add to dead letter queue for manual review
      await addToDeadLetterQueue(name, job, err);
    }
  });

  queues.set(name, queue);
  logger.info(`Queue '${name}' created with dead letter queue support`);
  
  return queue;
}

export async function createWorker<T = JobData>(
  queueName: string,
  processor: (job: Job<T>) => Promise<void>
): Promise<Worker<T>> {
  if (workers.has(queueName)) {
    return workers.get(queueName)! as Worker<T>;
  }

  const redis = await getRedis();
  const worker = new Worker<T>(queueName, processor, {
    connection: redis,
    concurrency: 5,
  });

  worker.on('completed', (job) => {
    logger.info(`Job ${job.id} in queue '${queueName}' completed`);
  });

  worker.on('failed', (job, err) => {
    logger.error(`Job ${job?.id} in queue '${queueName}' failed:`, err);
  });

  worker.on('error', (err) => {
    logger.error(`Worker error in queue '${queueName}':`, err);
  });

  workers.set(queueName, worker as Worker);
  logger.info(`Worker for queue '${queueName}' created`);
  
  return worker;
}

export async function addJob<T = JobData>(
  queueName: string,
  jobData: T,
  options?: {
    delay?: number;
    priority?: number;
    repeat?: {
      pattern: string;
    };
  }
): Promise<Job<T>> {
  const queue = await createQueue(queueName);
  const job = await queue.add(`${queueName}-job`, jobData, options);
  
  logger.info(`Job ${job.id} added to queue '${queueName}'`);
  return job;
}

export async function getQueueStats(queueName: string) {
  const queue = queues.get(queueName);
  if (!queue) {
    throw new Error(`Queue '${queueName}' not found`);
  }

  const [waiting, active, completed, failed] = await Promise.all([
    queue.getWaiting(),
    queue.getActive(),
    queue.getCompleted(),
    queue.getFailed(),
  ]);

  return {
    waiting: waiting.length,
    active: active.length,
    completed: completed.length,
    failed: failed.length,
  };
}

export async function closeQueues(): Promise<void> {
  // Close all workers first
  for (const [name, worker] of workers) {
    await worker.close();
    logger.info(`Worker for queue '${name}' closed`);
  }
  workers.clear();

  // Close all queues
  for (const [name, queue] of queues) {
    await queue.close();
    logger.info(`Queue '${name}' closed`);
  }
  queues.clear();
}

/**
 * Add failed job to dead letter queue for manual review
 */
async function addToDeadLetterQueue(originalQueue: string, job: Job, error: Error): Promise<void> {
  try {
    const deadLetterQueue = await createQueue(QUEUE_NAMES.DEAD_LETTER);
    
    await deadLetterQueue.add('dead-letter-job', {
      originalQueue,
      originalJobId: job.id,
      originalJobName: job.name,
      originalData: job.data,
      failureReason: error.message,
      failureStack: error.stack,
      attemptsMade: job.attemptsMade,
      failedAt: new Date().toISOString(),
      canRetry: true
    }, {
      // Dead letter jobs don't retry automatically
      attempts: 1,
      removeOnComplete: 1000, // Keep more dead letter jobs for review
      removeOnFail: 1000
    });
    
    logger.info(`Job ${job.id} from queue '${originalQueue}' added to dead letter queue`);
  } catch (dlqError) {
    logger.error(`Failed to add job to dead letter queue:`, dlqError);
  }
}

/**
 * Get dead letter queue jobs for manual review
 */
export async function getDeadLetterJobs(limit: number = 50): Promise<Job[]> {
  try {
    const deadLetterQueue = queues.get(QUEUE_NAMES.DEAD_LETTER);
    if (!deadLetterQueue) {
      const queue = await createQueue(QUEUE_NAMES.DEAD_LETTER);
      return queue.getCompleted(0, limit - 1);
    }
    
    return deadLetterQueue.getCompleted(0, limit - 1);
  } catch (error) {
    logger.error('Failed to get dead letter jobs:', error);
    return [];
  }
}

/**
 * Retry a job from the dead letter queue
 */
export async function retryDeadLetterJob(deadLetterJobId: string): Promise<boolean> {
  try {
    const deadLetterQueue = queues.get(QUEUE_NAMES.DEAD_LETTER) || await createQueue(QUEUE_NAMES.DEAD_LETTER);
    const deadLetterJob = await Job.fromId(deadLetterQueue, deadLetterJobId);
    
    if (!deadLetterJob) {
      logger.error(`Dead letter job ${deadLetterJobId} not found`);
      return false;
    }
    
    const { originalQueue, originalData, originalJobName } = deadLetterJob.data;
    
    // Add the job back to its original queue
    await addJob(originalQueue, originalData, {
      // Give it one more chance with higher priority
      priority: 10
    });
    
    // Mark the dead letter job as processed
    await deadLetterJob.remove();
    
    logger.info(`Dead letter job ${deadLetterJobId} retried in queue '${originalQueue}'`);
    return true;
    
  } catch (error) {
    logger.error(`Failed to retry dead letter job ${deadLetterJobId}:`, error);
    return false;
  }
}