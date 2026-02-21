import { Queue, Job } from 'bullmq';
import { logger } from '../utils/logger';
import { getRedis } from './redis';
import { QUEUE_NAMES } from './index';

export interface JobStatus {
  id: string;
  name: string;
  data: any;
  progress: number;
  processedOn?: number | undefined;
  finishedOn?: number | undefined;
  failedReason?: string;
  attemptsMade: number;
  attemptsMax: number;
  delay?: number;
  timestamp: number;
  opts: any;
}

export interface QueueHealth {
  name: string;
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: boolean;
  isHealthy: boolean;
  lastProcessed?: Date | undefined;
  errorRate: number;
}

export interface SystemHealth {
  overall: 'healthy' | 'degraded' | 'critical';
  queues: QueueHealth[];
  redis: {
    connected: boolean;
    memory: string;
    uptime: number;
  };
  workers: {
    [queueName: string]: {
      active: boolean;
      concurrency: number;
      processing: number;
    };
  };
}

/**
 * Job monitoring service for tracking queue health and job status
 */
export class JobMonitoringService {
  private queues: Map<string, Queue> = new Map();
  private healthCheckInterval?: NodeJS.Timeout | undefined;

  constructor() {
    this.initializeQueues();
  }

  /**
   * Initialize queue connections for monitoring
   */
  private async initializeQueues(): Promise<void> {
    try {
      const redis = await getRedis();
      
      for (const queueName of Object.values(QUEUE_NAMES)) {
        const queue = new Queue(queueName, { connection: redis });
        this.queues.set(queueName, queue);
      }
      
      logger.info('Job monitoring queues initialized');
    } catch (error) {
      logger.error('Failed to initialize monitoring queues:', error);
      throw error;
    }
  }

  /**
   * Start health monitoring with periodic checks
   */
  startHealthMonitoring(intervalMs: number = 60000): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }

    this.healthCheckInterval = setInterval(async () => {
      try {
        const health = await this.getSystemHealth();
        
        // Log warnings for unhealthy queues
        const unhealthyQueues = health.queues.filter(q => !q.isHealthy);
        if (unhealthyQueues.length > 0) {
          logger.warn('Unhealthy queues detected:', {
            queues: unhealthyQueues.map(q => ({
              name: q.name,
              waiting: q.waiting,
              failed: q.failed,
              errorRate: q.errorRate
            }))
          });
        }

        // Log critical system health
        if (health.overall === 'critical') {
          logger.error('System health is critical:', {
            redisConnected: health.redis.connected,
            unhealthyQueues: unhealthyQueues.length
          });
        }

      } catch (error) {
        logger.error('Health monitoring check failed:', error);
      }
    }, intervalMs);

    logger.info(`Health monitoring started with ${intervalMs}ms interval`);
  }

  /**
   * Stop health monitoring
   */
  stopHealthMonitoring(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = undefined;
      logger.info('Health monitoring stopped');
    }
  }

  /**
   * Get comprehensive system health status
   */
  async getSystemHealth(): Promise<SystemHealth> {
    try {
      const [queueHealths, redisInfo] = await Promise.all([
        this.getAllQueueHealth(),
        this.getRedisHealth()
      ]);

      // Determine overall health
      const criticalQueues = queueHealths.filter(q => !q.isHealthy && q.errorRate > 0.5);
      const degradedQueues = queueHealths.filter(q => !q.isHealthy && q.errorRate > 0.1);
      
      let overall: 'healthy' | 'degraded' | 'critical' = 'healthy';
      
      if (!redisInfo.connected || criticalQueues.length > 0) {
        overall = 'critical';
      } else if (degradedQueues.length > 0) {
        overall = 'degraded';
      }

      return {
        overall,
        queues: queueHealths,
        redis: redisInfo,
        workers: await this.getWorkerHealth()
      };

    } catch (error) {
      logger.error('Failed to get system health:', error);
      return {
        overall: 'critical',
        queues: [],
        redis: { connected: false, memory: '0', uptime: 0 },
        workers: {}
      };
    }
  }

  /**
   * Get health status for all queues
   */
  async getAllQueueHealth(): Promise<QueueHealth[]> {
    const healthPromises = Array.from(this.queues.entries()).map(
      ([name, queue]) => this.getQueueHealth(name, queue)
    );

    return Promise.all(healthPromises);
  }

  /**
   * Get health status for a specific queue
   */
  async getQueueHealth(name: string, queue: Queue): Promise<QueueHealth> {
    try {
      const [waiting, active, completed, failed, delayed] = await Promise.all([
        queue.getWaiting(),
        queue.getActive(),
        queue.getCompleted(0, 0), // Get count only
        queue.getFailed(0, 0),    // Get count only
        queue.getDelayed()
      ]);

      // Calculate error rate (failed / total processed)
      const totalProcessed = completed.length + failed.length;
      const errorRate = totalProcessed > 0 ? failed.length / totalProcessed : 0;

      // Get last processed job timestamp
      let lastProcessed: Date | undefined;
      if (completed.length > 0) {
        const lastJob = completed[0];
        lastProcessed = lastJob?.finishedOn ? new Date(lastJob.finishedOn) : undefined;
      }

      // Determine if queue is healthy
      const isHealthy = 
        errorRate < 0.1 && // Less than 10% error rate
        waiting.length < 1000 && // Not too many waiting jobs
        !queue.isPaused();

      return {
        name,
        waiting: waiting.length,
        active: active.length,
        completed: completed.length,
        failed: failed.length,
        delayed: delayed.length,
        paused: await queue.isPaused(),
        isHealthy,
        lastProcessed,
        errorRate: Math.round(errorRate * 100) / 100
      };

    } catch (error) {
      logger.error(`Failed to get health for queue ${name}:`, error);
      return {
        name,
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        paused: false,
        isHealthy: false,
        errorRate: 1.0
      };
    }
  }

  /**
   * Get Redis health information
   */
  async getRedisHealth(): Promise<{
    connected: boolean;
    memory: string;
    uptime: number;
  }> {
    try {
      const redis = await getRedis();
      const info = await redis.info('memory');
      const serverInfo = await redis.info('server');
      
      // Parse memory usage
      const memoryMatch = info.match(/used_memory_human:(.+)/);
      const memory = memoryMatch ? memoryMatch[1]!.trim() : '0';
      
      // Parse uptime
      const uptimeMatch = serverInfo.match(/uptime_in_seconds:(\d+)/);
      const uptime = uptimeMatch ? parseInt(uptimeMatch[1]!) : 0;

      return {
        connected: true,
        memory,
        uptime
      };

    } catch (error) {
      logger.error('Failed to get Redis health:', error);
      return {
        connected: false,
        memory: '0',
        uptime: 0
      };
    }
  }

  /**
   * Get worker health status (placeholder - would need worker registry)
   */
  async getWorkerHealth(): Promise<{
    [queueName: string]: {
      active: boolean;
      concurrency: number;
      processing: number;
    };
  }> {
    const workerHealth: { [queueName: string]: any } = {};
    
    for (const queueName of Object.values(QUEUE_NAMES)) {
      try {
        const queue = this.queues.get(queueName);
        if (queue) {
          const active = await queue.getActive();
          workerHealth[queueName] = {
            active: true, // Assume active if queue exists
            concurrency: 5, // Default concurrency from queue setup
            processing: active.length
          };
        }
      } catch (error) {
        workerHealth[queueName] = {
          active: false,
          concurrency: 0,
          processing: 0
        };
      }
    }
    
    return workerHealth;
  }

  /**
   * Get detailed job status
   */
  async getJobStatus(queueName: string, jobId: string): Promise<JobStatus | null> {
    try {
      const queue = this.queues.get(queueName);
      if (!queue) {
        throw new Error(`Queue ${queueName} not found`);
      }

      const job = await Job.fromId(queue, jobId);
      if (!job) {
        return null;
      }

      return {
        id: job.id!,
        name: job.name,
        data: job.data,
        progress: typeof job.progress === 'number' ? job.progress : 0,
        processedOn: job.processedOn || undefined,
        finishedOn: job.finishedOn || undefined,
        failedReason: job.failedReason,
        attemptsMade: job.attemptsMade,
        attemptsMax: job.opts.attempts || 3,
        delay: job.delay,
        timestamp: job.timestamp,
        opts: job.opts
      };

    } catch (error) {
      logger.error(`Failed to get job status for ${queueName}:${jobId}:`, error);
      return null;
    }
  }

  /**
   * Get recent jobs for a queue
   */
  async getRecentJobs(
    queueName: string, 
    status: 'waiting' | 'active' | 'completed' | 'failed' = 'completed',
    limit: number = 10
  ): Promise<JobStatus[]> {
    try {
      const queue = this.queues.get(queueName);
      if (!queue) {
        throw new Error(`Queue ${queueName} not found`);
      }

      let jobs: Job[];
      
      switch (status) {
        case 'waiting':
          jobs = await queue.getWaiting(0, limit - 1);
          break;
        case 'active':
          jobs = await queue.getActive(0, limit - 1);
          break;
        case 'completed':
          jobs = await queue.getCompleted(0, limit - 1);
          break;
        case 'failed':
          jobs = await queue.getFailed(0, limit - 1);
          break;
        default:
          jobs = [];
      }

      return jobs.map(job => ({
        id: job.id!,
        name: job.name,
        data: job.data,
        progress: typeof job.progress === 'number' ? job.progress : 0,
        processedOn: job.processedOn || undefined,
        finishedOn: job.finishedOn || undefined,
        failedReason: job.failedReason,
        attemptsMade: job.attemptsMade,
        attemptsMax: job.opts.attempts || 3,
        delay: job.delay,
        timestamp: job.timestamp,
        opts: job.opts
      }));

    } catch (error) {
      logger.error(`Failed to get recent jobs for ${queueName}:`, error);
      return [];
    }
  }

  /**
   * Retry failed jobs in a queue
   */
  async retryFailedJobs(queueName: string, limit: number = 10): Promise<number> {
    try {
      const queue = this.queues.get(queueName);
      if (!queue) {
        throw new Error(`Queue ${queueName} not found`);
      }

      const failedJobs = await queue.getFailed(0, limit - 1);
      let retriedCount = 0;

      for (const job of failedJobs) {
        try {
          await job.retry();
          retriedCount++;
          logger.info(`Retried failed job ${job.id} in queue ${queueName}`);
        } catch (error) {
          logger.error(`Failed to retry job ${job.id}:`, error);
        }
      }

      logger.info(`Retried ${retriedCount}/${failedJobs.length} failed jobs in queue ${queueName}`);
      return retriedCount;

    } catch (error) {
      logger.error(`Failed to retry jobs in queue ${queueName}:`, error);
      return 0;
    }
  }

  /**
   * Clean up old jobs
   */
  async cleanupOldJobs(
    queueName: string, 
    olderThanMs: number = 7 * 24 * 60 * 60 * 1000 // 7 days
  ): Promise<number> {
    try {
      const queue = this.queues.get(queueName);
      if (!queue) {
        throw new Error(`Queue ${queueName} not found`);
      }

      const cutoffTime = Date.now() - olderThanMs;
      
      // Clean completed jobs
      const completedCleaned = await queue.clean(cutoffTime, 100, 'completed');
      
      // Clean failed jobs
      const failedCleaned = await queue.clean(cutoffTime, 100, 'failed');
      
      const totalCleaned = completedCleaned.length + failedCleaned.length;
      
      logger.info(`Cleaned ${totalCleaned} old jobs from queue ${queueName}`, {
        completed: completedCleaned.length,
        failed: failedCleaned.length
      });

      return totalCleaned;

    } catch (error) {
      logger.error(`Failed to cleanup old jobs in queue ${queueName}:`, error);
      return 0;
    }
  }

  /**
   * Close monitoring connections
   */
  async close(): Promise<void> {
    this.stopHealthMonitoring();
    
    for (const [name, queue] of this.queues) {
      try {
        await queue.close();
        logger.debug(`Closed monitoring queue ${name}`);
      } catch (error) {
        logger.error(`Failed to close monitoring queue ${name}:`, error);
      }
    }
    
    this.queues.clear();
    logger.info('Job monitoring service closed');
  }
}

// Export singleton instance
export const jobMonitoringService = new JobMonitoringService();