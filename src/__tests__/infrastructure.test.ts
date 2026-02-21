import { config } from '../config';
import { logger } from '../utils/logger';
import { createServer } from '../server';
import { systemMonitor, SystemMonitor } from '../services/system-monitor';
import { backupService, BackupService } from '../services/backup-service';
import { errorManagementService } from '../services/error-management';
import { NotificationService } from '../services/notification-service';
import * as fc from 'fast-check';

// Mock dependencies
jest.mock('../utils/logger');
jest.mock('../config', () => ({
  config: {
    database: {
      host: 'localhost',
      port: 5432,
      name: 'instagram_automation_test'
    },
    redis: {
      host: 'localhost',
      port: 6379
    },
    apis: {
      dribbble: { apiKey: 'test' },
      instagram: { accessToken: 'test' },
      openai: { apiKey: 'test' }
    },
    app: {
      port: 3000,
      env: 'test'
    },
    automation: {
      mode: 'review',
      likesThreshold: 100,
      maxShotsPerDay: 10,
      minSpacingHours: 4
    },
    storage: {
      path: '/tmp/test-storage'
    },
    security: {
      jwtSecret: 'test-secret'
    }
  }
}));

describe('Infrastructure Setup', () => {
  let mockNotificationService: jest.Mocked<NotificationService>;

  beforeEach(() => {
    // Create mock notification service
    mockNotificationService = {
      sendCriticalAlert: jest.fn().mockResolvedValue([{ sent: true, method: 'log' }]),
      checkPendingReviewTimeouts: jest.fn().mockResolvedValue([]),
      getNotificationConfig: jest.fn().mockResolvedValue({
        pendingReviewTimeoutHours: 48,
        enableEmailNotifications: false,
        enableSlackNotifications: false
      }),
      updateNotificationConfig: jest.fn().mockResolvedValue({
        pendingReviewTimeoutHours: 48,
        enableEmailNotifications: false,
        enableSlackNotifications: false
      }),
      getNotificationStats: jest.fn().mockResolvedValue({
        pendingReviewCount: 0,
        overdueCount: 0,
        averageReviewTimeHours: 0
      })
    } as any;
  });

  describe('Configuration', () => {
    test('should load configuration with required fields', () => {
      expect(config).toBeDefined();
      expect(config.database).toBeDefined();
      expect(config.redis).toBeDefined();
      expect(config.apis).toBeDefined();
      expect(config.app).toBeDefined();
      expect(config.automation).toBeDefined();
      expect(config.storage).toBeDefined();
      expect(config.security).toBeDefined();
    });

    test('should have valid database configuration', () => {
      expect(config.database.host).toBe('localhost');
      expect(config.database.port).toBe(5432);
      expect(config.database.name).toBe('instagram_automation_test');
    });

    test('should have valid automation configuration', () => {
      expect(['automatic', 'review']).toContain(config.automation.mode);
      expect(config.automation.likesThreshold).toBeGreaterThan(0);
      expect(config.automation.maxShotsPerDay).toBeGreaterThan(0);
      expect(config.automation.minSpacingHours).toBeGreaterThan(0);
    });
  });

  describe('Logger', () => {
    test('should have all required log methods', () => {
      expect(typeof logger.error).toBe('function');
      expect(typeof logger.warn).toBe('function');
      expect(typeof logger.info).toBe('function');
      expect(typeof logger.debug).toBe('function');
    });

    test('should not throw when logging messages', () => {
      expect(() => logger.info('Test message')).not.toThrow();
      expect(() => logger.error('Test error', new Error('test'))).not.toThrow();
    });
  });

  describe('Server', () => {
    test('should create server instance', () => {
      const server = createServer();
      expect(server).toBeDefined();
      expect(typeof server.listen).toBe('function');
    });
  });

  describe('SystemMonitor', () => {
    beforeEach(() => {
      systemMonitor.setNotificationService(mockNotificationService);
    });

    afterEach(() => {
      systemMonitor.stopMonitoring();
    });

    describe('Health Checks', () => {
      it('should perform comprehensive health check', async () => {
        const health = await systemMonitor.performHealthCheck();

        expect(health).toHaveProperty('overall');
        expect(health).toHaveProperty('components');
        expect(health).toHaveProperty('timestamp');
        
        // Check all required components
        expect(health.components).toHaveProperty('database');
        expect(health.components).toHaveProperty('redis');
        expect(health.components).toHaveProperty('storage');
        expect(health.components).toHaveProperty('memory');
        expect(health.components).toHaveProperty('dribbbleApi');
        expect(health.components).toHaveProperty('instagramApi');
        expect(health.components).toHaveProperty('aiService');

        // Verify component structure
        Object.values(health.components).forEach(component => {
          expect(component).toHaveProperty('status');
          expect(component).toHaveProperty('lastChecked');
          expect(['healthy', 'degraded', 'unhealthy']).toContain(component.status);
        });
      });

      it('should calculate overall health correctly', async () => {
        const health = await systemMonitor.performHealthCheck();
        expect(['healthy', 'degraded', 'unhealthy']).toContain(health.overall);
      });

      it('should include metrics in component health', async () => {
        const health = await systemMonitor.performHealthCheck();
        
        // Database should have response time metrics
        if (health.components.database.metrics) {
          expect(health.components.database.metrics).toHaveProperty('responseTimeMs');
        }

        // Memory should have usage percentage
        if (health.components.memory.metrics) {
          expect(health.components.memory.metrics).toHaveProperty('usagePercentage');
        }
      });
    });

    describe('System Metrics', () => {
      it('should collect comprehensive system metrics', async () => {
        const metrics = await systemMonitor.getSystemMetrics();

        expect(metrics).toHaveProperty('memoryUsage');
        expect(metrics).toHaveProperty('storageUsage');
        expect(metrics).toHaveProperty('errorRates');
        expect(metrics).toHaveProperty('apiHealth');
        expect(metrics).toHaveProperty('performance');
        expect(metrics).toHaveProperty('network');

        // Memory usage details
        expect(metrics.memoryUsage).toHaveProperty('percentage');
        expect(metrics.memoryUsage).toHaveProperty('heapUsed');
        expect(metrics.memoryUsage).toHaveProperty('heapTotal');
        expect(metrics.memoryUsage).toHaveProperty('external');

        // Performance metrics
        expect(metrics.performance).toHaveProperty('cpuUsage');
        expect(metrics.performance).toHaveProperty('loadAverage');
        expect(metrics.performance).toHaveProperty('uptime');
        expect(metrics.performance).toHaveProperty('eventLoopDelay');

        // Network metrics
        expect(metrics.network).toHaveProperty('activeConnections');
        expect(metrics.network).toHaveProperty('requestsPerMinute');
        expect(metrics.network).toHaveProperty('averageResponseTime');
      });

      it('should track memory usage accurately', async () => {
        const metrics = await systemMonitor.getSystemMetrics();
        
        expect(typeof metrics.memoryUsage.percentage).toBe('number');
        expect(metrics.memoryUsage.percentage).toBeGreaterThanOrEqual(0);
        expect(metrics.memoryUsage.percentage).toBeLessThanOrEqual(100);
        
        expect(metrics.memoryUsage.heapUsed).toBeGreaterThan(0);
        expect(metrics.memoryUsage.heapTotal).toBeGreaterThan(0);
      });

      it('should track performance metrics', async () => {
        const metrics = await systemMonitor.getSystemMetrics();
        
        expect(typeof metrics.performance.cpuUsage).toBe('number');
        expect(metrics.performance.uptime).toBeGreaterThan(0);
        expect(Array.isArray(metrics.performance.loadAverage)).toBe(true);
        expect(metrics.performance.loadAverage).toHaveLength(3);
      });
    });

    describe('Monitoring Lifecycle', () => {
      it('should start and stop monitoring', () => {
        expect(() => systemMonitor.startMonitoring()).not.toThrow();
        expect(() => systemMonitor.stopMonitoring()).not.toThrow();
      });

      it('should handle multiple start calls gracefully', () => {
        systemMonitor.startMonitoring();
        expect(() => systemMonitor.startMonitoring()).not.toThrow();
        systemMonitor.stopMonitoring();
      });
    });

    describe('Request Tracking', () => {
      it('should record request metrics', async () => {
        systemMonitor.recordRequest(100);
        systemMonitor.recordRequest(200);
        systemMonitor.recordRequest(150);

        const metrics = await systemMonitor.getSystemMetrics();
        
        // Should have recorded requests (exact values depend on timing)
        expect(typeof metrics.network.averageResponseTime).toBe('number');
        expect(typeof metrics.network.requestsPerMinute).toBe('number');
      });
    });

    describe('System Diagnostics', () => {
      it('should provide comprehensive diagnostics', async () => {
        const diagnostics = await systemMonitor.getSystemDiagnostics();

        expect(diagnostics).toHaveProperty('health');
        expect(diagnostics).toHaveProperty('metrics');
        expect(diagnostics).toHaveProperty('diagnostics');

        expect(diagnostics.diagnostics).toHaveProperty('nodeVersion');
        expect(diagnostics.diagnostics).toHaveProperty('platform');
        expect(diagnostics.diagnostics).toHaveProperty('architecture');
        expect(diagnostics.diagnostics).toHaveProperty('environment');
        expect(diagnostics.diagnostics).toHaveProperty('timezone');
        expect(diagnostics.diagnostics).toHaveProperty('processId');

        expect(diagnostics.diagnostics.processId).toBe(process.pid);
      });
    });
  });

  describe('BackupService', () => {
    let testBackupService: BackupService;

    beforeEach(() => {
      testBackupService = new BackupService();
    });

    describe('Configuration', () => {
      it('should update configuration', () => {
        const newConfig = {
          retentionDays: 60,
          maxBackups: 100,
          compressionEnabled: false
        };

        expect(() => testBackupService.updateConfig(newConfig)).not.toThrow();
      });
    });

    describe('Backup Creation', () => {
      it('should create backup with unique ID', async () => {
        // Mock file system operations
        const fs = require('fs').promises;
        jest.spyOn(fs, 'mkdir').mockResolvedValue(undefined);
        jest.spyOn(fs, 'writeFile').mockResolvedValue(undefined);
        jest.spyOn(fs, 'stat').mockResolvedValue({ isDirectory: () => true });
        jest.spyOn(fs, 'readdir').mockResolvedValue([]);

        const backupId = await testBackupService.createBackup('manual');
        
        expect(typeof backupId).toBe('string');
        expect(backupId).toMatch(/^backup_/);
      });

      it('should handle backup creation errors gracefully', async () => {
        // Mock file system error
        const fs = require('fs').promises;
        jest.spyOn(fs, 'mkdir').mockRejectedValue(new Error('Permission denied'));

        await expect(testBackupService.createBackup()).rejects.toThrow('Permission denied');
      });
    });

    describe('Backup Listing', () => {
      it('should list backups', async () => {
        // Mock file system operations
        const fs = require('fs').promises;
        jest.spyOn(fs, 'mkdir').mockResolvedValue(undefined);
        jest.spyOn(fs, 'readdir').mockResolvedValue([]);

        const backups = await testBackupService.listBackups();
        expect(Array.isArray(backups)).toBe(true);
      });

      it('should handle missing backup directory', async () => {
        const fs = require('fs').promises;
        jest.spyOn(fs, 'mkdir').mockResolvedValue(undefined);
        jest.spyOn(fs, 'readdir').mockRejectedValue(new Error('Directory not found'));

        const backups = await testBackupService.listBackups();
        expect(backups).toEqual([]);
      });
    });

    describe('Backup Statistics', () => {
      it('should provide backup statistics', async () => {
        const fs = require('fs').promises;
        jest.spyOn(fs, 'mkdir').mockResolvedValue(undefined);
        jest.spyOn(fs, 'readdir').mockResolvedValue([]);

        const stats = await testBackupService.getBackupStats();
        
        expect(stats).toHaveProperty('totalBackups');
        expect(stats).toHaveProperty('totalSize');
        expect(stats).toHaveProperty('failedBackups');
        expect(typeof stats.totalBackups).toBe('number');
        expect(typeof stats.totalSize).toBe('number');
        expect(typeof stats.failedBackups).toBe('number');
      });
    });

    describe('Backup Restoration', () => {
      it('should handle restore for non-existent backup', async () => {
        const result = await testBackupService.restoreBackup('non-existent-backup');
        expect(result).toBe(false);
      });
    });

    describe('Backup Deletion', () => {
      it('should delete backup', async () => {
        const fs = require('fs').promises;
        jest.spyOn(fs, 'rm').mockResolvedValue(undefined);

        const result = await testBackupService.deleteBackup('test-backup');
        expect(result).toBe(true);
      });

      it('should handle deletion errors', async () => {
        const fs = require('fs').promises;
        jest.spyOn(fs, 'rm').mockRejectedValue(new Error('Permission denied'));

        const result = await testBackupService.deleteBackup('test-backup');
        expect(result).toBe(false);
      });
    });

    describe('Automatic Scheduling', () => {
      it('should schedule automatic backups', () => {
        expect(() => testBackupService.scheduleAutomaticBackups()).not.toThrow();
      });
    });
  });

  describe('Integration Tests', () => {
    beforeEach(async () => {
      await errorManagementService.initialize(mockNotificationService);
    });

    afterEach(async () => {
      await errorManagementService.shutdown();
    });

    it('should integrate system monitoring with error management', async () => {
      const systemStatus = await errorManagementService.getSystemStatus();
      
      expect(systemStatus).toHaveProperty('healthy');
      expect(systemStatus).toHaveProperty('systemMetrics');
      expect(systemStatus.systemMetrics).toHaveProperty('memoryUsage');
      expect(systemStatus.systemMetrics).toHaveProperty('storageUsage');
    });

    it('should perform health checks through error management', async () => {
      await errorManagementService.performHealthCheck();
      
      const systemStatus = await errorManagementService.getSystemStatus();
      expect(systemStatus.lastHealthCheck).toBeDefined();
    });

    it('should provide comprehensive error management statistics', async () => {
      const stats = await errorManagementService.getErrorManagementStats();
      
      expect(stats).toHaveProperty('errorStats');
      expect(stats).toHaveProperty('systemHealth');
      expect(stats).toHaveProperty('isInitialized');
      expect(stats.isInitialized).toBe(true);
    });
  });

  describe('Property-based testing setup', () => {
    test('fast-check should be available and working', () => {
      fc.assert(
        fc.property(fc.integer(), fc.integer(), (a, b) => {
          return a + b === b + a; // Commutative property
        })
      );
    });

    test('should generate valid test data', () => {
      fc.assert(
        fc.property(
          fc.record({
            likes: fc.integer({ min: 0, max: 10000 }),
            views: fc.integer({ min: 0, max: 100000 }),
            comments: fc.integer({ min: 0, max: 1000 }),
          }),
          (metrics) => {
            expect(metrics.likes).toBeGreaterThanOrEqual(0);
            expect(metrics.views).toBeGreaterThanOrEqual(0);
            expect(metrics.comments).toBeGreaterThanOrEqual(0);
            return true;
          }
        )
      );
    });
  });
});