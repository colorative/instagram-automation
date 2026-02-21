import { logger } from '../utils/logger';
import { connectRedis } from '../queue/redis';
import { initializeWorkers } from '../queue/workers';
import { jobMonitoringService } from '../queue/monitoring';
import { automationSchedulerService } from './automation-scheduler';
import { systemRecoveryService } from './system-recovery';

/**
 * Main job system service that initializes and manages all job-related components
 */
export class JobSystemService {
  private isInitialized = false;
  private isShuttingDown = false;

  /**
   * Initialize the complete job system
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      logger.warn('Job system already initialized');
      return;
    }

    logger.info('Initializing job system...');

    try {
      // 1. Connect to Redis
      logger.info('Connecting to Redis...');
      await connectRedis();

      // 2. Initialize system recovery service
      logger.info('Initializing system recovery...');
      await systemRecoveryService.initialize();

      // 3. Check for recovery needs
      logger.info('Checking for system recovery needs...');
      const recoveryPlan = await systemRecoveryService.checkForRecovery();
      
      if (recoveryPlan.recoveryActions.length > 0) {
        logger.info(`System recovery needed: ${recoveryPlan.recoveryActions.length} actions`);
        const recoverySuccess = await systemRecoveryService.executeRecovery(recoveryPlan);
        
        if (!recoverySuccess) {
          logger.error('System recovery failed, but continuing with initialization');
        }
      }

      // 4. Initialize job workers
      logger.info('Initializing job workers...');
      await initializeWorkers();

      // 5. Initialize automation scheduler
      logger.info('Initializing automation scheduler...');
      await automationSchedulerService.initialize();

      // 6. Start job monitoring
      logger.info('Starting job monitoring...');
      jobMonitoringService.startHealthMonitoring();

      // 7. Set up graceful shutdown handlers
      this.setupShutdownHandlers();

      this.isInitialized = true;
      logger.info('Job system initialized successfully');

    } catch (error) {
      logger.error('Failed to initialize job system:', error);
      throw error;
    }
  }

  /**
   * Get system health status
   */
  async getSystemHealth() {
    if (!this.isInitialized) {
      return {
        overall: 'critical' as const,
        message: 'Job system not initialized'
      };
    }

    return jobMonitoringService.getSystemHealth();
  }

  /**
   * Get automation statistics
   */
  async getAutomationStats() {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return automationSchedulerService.getAutomationStats();
  }

  /**
   * Trigger manual ingestion
   */
  async triggerIngestion(maxShots?: number) {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return automationSchedulerService.triggerImmediateIngestion(maxShots);
  }

  /**
   * Process unprocessed shots
   */
  async processUnprocessedShots() {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return automationSchedulerService.processUnprocessedShots();
  }

  /**
   * Process scheduled posts
   */
  async processScheduledPosts() {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return automationSchedulerService.processScheduledPosts();
  }

  /**
   * Pause automation
   */
  async pauseAutomation() {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return automationSchedulerService.pauseAutomation();
  }

  /**
   * Resume automation
   */
  async resumeAutomation() {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return automationSchedulerService.resumeAutomation();
  }

  /**
   * Create system checkpoint
   */
  async createCheckpoint() {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return systemRecoveryService.createCheckpoint();
  }

  /**
   * Get recent jobs for monitoring
   */
  async getRecentJobs(queueName: string, status: 'waiting' | 'active' | 'completed' | 'failed' = 'completed', limit: number = 10) {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return jobMonitoringService.getRecentJobs(queueName, status, limit);
  }

  /**
   * Retry failed jobs
   */
  async retryFailedJobs(queueName: string, limit: number = 10) {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return jobMonitoringService.retryFailedJobs(queueName, limit);
  }

  /**
   * Clean up old jobs
   */
  async cleanupOldJobs(queueName: string, olderThanMs?: number) {
    if (!this.isInitialized) {
      throw new Error('Job system not initialized');
    }

    return jobMonitoringService.cleanupOldJobs(queueName, olderThanMs);
  }

  /**
   * Setup graceful shutdown handlers
   */
  private setupShutdownHandlers(): void {
    const shutdown = async (signal: string) => {
      if (this.isShuttingDown) {
        logger.warn('Shutdown already in progress, forcing exit');
        process.exit(1);
      }

      this.isShuttingDown = true;
      logger.info(`Received ${signal}, starting graceful shutdown...`);

      try {
        await this.shutdown();
        logger.info('Graceful shutdown completed');
        process.exit(0);
      } catch (error) {
        logger.error('Error during shutdown:', error);
        process.exit(1);
      }
    };

    // Handle various shutdown signals
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGUSR2', () => shutdown('SIGUSR2')); // nodemon restart

    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught exception:', error);
      shutdown('uncaughtException');
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled rejection at:', promise, 'reason:', reason);
      shutdown('unhandledRejection');
    });
  }

  /**
   * Graceful shutdown of the job system
   */
  async shutdown(): Promise<void> {
    if (!this.isInitialized) {
      logger.info('Job system not initialized, nothing to shutdown');
      return;
    }

    logger.info('Shutting down job system...');

    try {
      // 1. Stop accepting new jobs by pausing automation
      logger.info('Pausing automation...');
      await automationSchedulerService.pauseAutomation();

      // 2. Stop health monitoring
      logger.info('Stopping health monitoring...');
      jobMonitoringService.stopHealthMonitoring();

      // 3. Create final checkpoint
      logger.info('Creating final checkpoint...');
      await systemRecoveryService.shutdown();

      // 4. Close monitoring service
      logger.info('Closing monitoring service...');
      await jobMonitoringService.close();

      // 5. Close queues and workers (imported from queue module)
      logger.info('Closing queues and workers...');
      const { closeQueues } = await import('../queue');
      await closeQueues();

      // 6. Close Redis connection
      logger.info('Closing Redis connection...');
      const { closeRedis } = await import('../queue/redis');
      await closeRedis();

      this.isInitialized = false;
      logger.info('Job system shutdown completed');

    } catch (error) {
      logger.error('Error during job system shutdown:', error);
      throw error;
    }
  }

  /**
   * Check if the job system is initialized
   */
  isReady(): boolean {
    return this.isInitialized && !this.isShuttingDown;
  }

  /**
   * Get initialization status
   */
  getStatus(): {
    initialized: boolean;
    shuttingDown: boolean;
    ready: boolean;
  } {
    return {
      initialized: this.isInitialized,
      shuttingDown: this.isShuttingDown,
      ready: this.isReady()
    };
  }
}

// Export singleton instance
export const jobSystemService = new JobSystemService();