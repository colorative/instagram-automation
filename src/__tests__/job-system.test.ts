import { jobSystemService } from '../services/job-system';
import { automationSchedulerService } from '../services/automation-scheduler';
import { systemRecoveryService } from '../services/system-recovery';
import { jobMonitoringService } from '../queue/monitoring';

// Mock external dependencies
jest.mock('../queue/redis', () => ({
  connectRedis: jest.fn().mockResolvedValue({}),
  closeRedis: jest.fn().mockResolvedValue(undefined),
  getRedis: jest.fn().mockResolvedValue({
    ping: jest.fn().mockResolvedValue('PONG'),
    set: jest.fn().mockResolvedValue('OK'),
    get: jest.fn().mockResolvedValue(null),
    del: jest.fn().mockResolvedValue(1),
    info: jest.fn().mockResolvedValue('used_memory_human:1.5M\nuptime_in_seconds:3600'),
    quit: jest.fn().mockResolvedValue('OK')
  })
}));

jest.mock('../queue/workers', () => ({
  initializeWorkers: jest.fn().mockResolvedValue(undefined)
}));

jest.mock('../services/automation-scheduler', () => ({
  automationSchedulerService: {
    initialize: jest.fn().mockResolvedValue(undefined),
    getAutomationStats: jest.fn().mockResolvedValue({
      mode: 'automatic',
      todayIngested: 5,
      todayProcessed: 5,
      todayScheduled: 3,
      todayPublished: 2,
      pendingReview: 0,
      failed: 0
    }),
    triggerImmediateIngestion: jest.fn().mockResolvedValue(undefined),
    processUnprocessedShots: jest.fn().mockResolvedValue(3),
    processScheduledPosts: jest.fn().mockResolvedValue(2),
    pauseAutomation: jest.fn().mockResolvedValue(undefined),
    resumeAutomation: jest.fn().mockResolvedValue(undefined)
  }
}));

jest.mock('../services/system-recovery', () => ({
  systemRecoveryService: {
    initialize: jest.fn().mockResolvedValue(undefined),
    checkForRecovery: jest.fn().mockResolvedValue({
      checkpointFound: false,
      recoveryActions: [],
      estimatedRecoveryTime: 0
    }),
    executeRecovery: jest.fn().mockResolvedValue(true),
    createCheckpoint: jest.fn().mockResolvedValue({
      timestamp: new Date(),
      queueStates: {},
      postStates: { draft: 0, pendingReview: 0, scheduled: 0, posted: 0, failed: 0, rejected: 0 },
      systemConfig: { automationMode: 'automatic' }
    }),
    shutdown: jest.fn().mockResolvedValue(undefined)
  }
}));

jest.mock('../queue/monitoring', () => ({
  jobMonitoringService: {
    startHealthMonitoring: jest.fn(),
    stopHealthMonitoring: jest.fn(),
    getSystemHealth: jest.fn().mockResolvedValue({
      overall: 'healthy',
      queues: [],
      redis: { connected: true, memory: '1.5M', uptime: 3600 },
      workers: {}
    }),
    getRecentJobs: jest.fn().mockResolvedValue([]),
    retryFailedJobs: jest.fn().mockResolvedValue(0),
    cleanupOldJobs: jest.fn().mockResolvedValue(0),
    close: jest.fn().mockResolvedValue(undefined)
  }
}));

jest.mock('../queue', () => ({
  closeQueues: jest.fn().mockResolvedValue(undefined)
}));

describe('Job System Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Initialization', () => {
    test('should initialize all components successfully', async () => {
      const result = await jobSystemService.initialize();
      
      expect(result).toBeUndefined();
      expect(systemRecoveryService.initialize).toHaveBeenCalled();
      expect(systemRecoveryService.checkForRecovery).toHaveBeenCalled();
      expect(automationSchedulerService.initialize).toHaveBeenCalled();
      expect(jobMonitoringService.startHealthMonitoring).toHaveBeenCalled();
    });

    test('should handle recovery when needed', async () => {
      const mockRecoveryPlan = {
        checkpointFound: true,
        recoveryActions: [
          {
            type: 'requeue-processing' as const,
            description: 'Requeue 2 processing jobs',
            itemCount: 2,
            priority: 8
          }
        ],
        estimatedRecoveryTime: 5
      };

      (systemRecoveryService.checkForRecovery as jest.Mock).mockResolvedValue(mockRecoveryPlan);

      await jobSystemService.initialize();

      expect(systemRecoveryService.executeRecovery).toHaveBeenCalledWith(mockRecoveryPlan);
    });

    test('should return correct status after initialization', async () => {
      await jobSystemService.initialize();
      
      const status = jobSystemService.getStatus();
      expect(status.initialized).toBe(true);
      expect(status.shuttingDown).toBe(false);
      expect(status.ready).toBe(true);
    });
  });

  describe('System Health', () => {
    test('should return system health when initialized', async () => {
      await jobSystemService.initialize();
      
      const health = await jobSystemService.getSystemHealth();
      
      expect(health.overall).toBe('healthy');
      expect(jobMonitoringService.getSystemHealth).toHaveBeenCalled();
    });

    test('should return critical status when not initialized', async () => {
      const health = await jobSystemService.getSystemHealth();
      
      expect(health.overall).toBe('critical');
      expect((health as any).message).toBe('Job system not initialized');
    });
  });

  describe('Automation Control', () => {
    beforeEach(async () => {
      await jobSystemService.initialize();
    });

    test('should get automation statistics', async () => {
      const stats = await jobSystemService.getAutomationStats();
      
      expect(stats.mode).toBe('automatic');
      expect(stats.todayIngested).toBe(5);
      expect(automationSchedulerService.getAutomationStats).toHaveBeenCalled();
    });

    test('should trigger manual ingestion', async () => {
      await jobSystemService.triggerIngestion(10);
      
      expect(automationSchedulerService.triggerImmediateIngestion).toHaveBeenCalledWith(10);
    });

    test('should process unprocessed shots', async () => {
      const result = await jobSystemService.processUnprocessedShots();
      
      expect(result).toBe(3);
      expect(automationSchedulerService.processUnprocessedShots).toHaveBeenCalled();
    });

    test('should process scheduled posts', async () => {
      const result = await jobSystemService.processScheduledPosts();
      
      expect(result).toBe(2);
      expect(automationSchedulerService.processScheduledPosts).toHaveBeenCalled();
    });

    test('should pause and resume automation', async () => {
      await jobSystemService.pauseAutomation();
      expect(automationSchedulerService.pauseAutomation).toHaveBeenCalled();

      await jobSystemService.resumeAutomation();
      expect(automationSchedulerService.resumeAutomation).toHaveBeenCalled();
    });
  });

  describe('System Recovery', () => {
    beforeEach(async () => {
      await jobSystemService.initialize();
    });

    test('should create system checkpoint', async () => {
      const checkpoint = await jobSystemService.createCheckpoint();
      
      expect(checkpoint.timestamp).toBeInstanceOf(Date);
      expect(systemRecoveryService.createCheckpoint).toHaveBeenCalled();
    });
  });

  describe('Job Monitoring', () => {
    beforeEach(async () => {
      await jobSystemService.initialize();
    });

    test('should get recent jobs', async () => {
      const jobs = await jobSystemService.getRecentJobs('ingestion', 'completed', 5);
      
      expect(Array.isArray(jobs)).toBe(true);
      expect(jobMonitoringService.getRecentJobs).toHaveBeenCalledWith('ingestion', 'completed', 5);
    });

    test('should retry failed jobs', async () => {
      const result = await jobSystemService.retryFailedJobs('processing', 5);
      
      expect(result).toBe(0);
      expect(jobMonitoringService.retryFailedJobs).toHaveBeenCalledWith('processing', 5);
    });

    test('should cleanup old jobs', async () => {
      const result = await jobSystemService.cleanupOldJobs('publishing');
      
      expect(result).toBe(0);
      expect(jobMonitoringService.cleanupOldJobs).toHaveBeenCalledWith('publishing', undefined);
    });
  });

  describe('Error Handling', () => {
    test('should throw error when calling methods before initialization', async () => {
      await expect(jobSystemService.getAutomationStats()).rejects.toThrow('Job system not initialized');
      await expect(jobSystemService.triggerIngestion()).rejects.toThrow('Job system not initialized');
      await expect(jobSystemService.processUnprocessedShots()).rejects.toThrow('Job system not initialized');
    });

    test('should handle initialization errors gracefully', async () => {
      (systemRecoveryService.initialize as jest.Mock).mockRejectedValue(new Error('Redis connection failed'));
      
      await expect(jobSystemService.initialize()).rejects.toThrow('Redis connection failed');
    });
  });

  describe('Shutdown', () => {
    test('should shutdown gracefully when initialized', async () => {
      await jobSystemService.initialize();
      await jobSystemService.shutdown();
      
      expect(automationSchedulerService.pauseAutomation).toHaveBeenCalled();
      expect(jobMonitoringService.stopHealthMonitoring).toHaveBeenCalled();
      expect(systemRecoveryService.shutdown).toHaveBeenCalled();
      expect(jobMonitoringService.close).toHaveBeenCalled();
    });

    test('should handle shutdown when not initialized', async () => {
      await jobSystemService.shutdown();
      
      // Should not throw error and should complete gracefully
      expect(true).toBe(true);
    });
  });
});