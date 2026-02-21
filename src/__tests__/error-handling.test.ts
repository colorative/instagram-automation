import { ErrorHandler, ErrorCategory, ErrorSeverity } from '../services/error-handler';
import { DegradationService, DegradationMode } from '../services/degradation-service';
import { SystemMonitor } from '../services/system-monitor';
import { ErrorManagementService } from '../services/error-management';
import { NotificationService } from '../services/notification-service';
import { ExternalApiError, ValidationError, NotFoundError, AppError } from '../types';

// Mock dependencies
jest.mock('../utils/logger');
jest.mock('../config');

describe('Error Handling System', () => {
  let errorHandler: ErrorHandler;
  let degradationService: DegradationService;
  let systemMonitor: SystemMonitor;
  let errorManagementService: ErrorManagementService;
  let mockNotificationService: jest.Mocked<NotificationService>;

  beforeEach(() => {
    // Reset singletons
    errorHandler = ErrorHandler.getInstance();
    degradationService = new DegradationService();
    systemMonitor = new SystemMonitor();
    errorManagementService = new ErrorManagementService();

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

    // Clear error history
    errorHandler.clearHistory();
  });

  describe('ErrorHandler', () => {
    beforeEach(() => {
      errorHandler.setNotificationService(mockNotificationService);
    });

    describe('Error Categorization', () => {
      it('should categorize API errors correctly', async () => {
        const apiError = new ExternalApiError('Dribbble', 'Rate limit exceeded');
        const result = await errorHandler.handleError(apiError, { component: 'dribbble' });

        expect(result.handled).toBe(true);
        expect(result.shouldRetry).toBe(true);
        expect(result.shouldNotify).toBe(false); // Medium severity in test env
      });

      it('should categorize validation errors correctly', async () => {
        const validationError = new ValidationError('Invalid input', 'email');
        const result = await errorHandler.handleError(validationError);

        expect(result.handled).toBe(true);
        expect(result.shouldRetry).toBe(false);
        expect(result.shouldNotify).toBe(false);
      });

      it('should categorize resource constraint errors correctly', async () => {
        const resourceError = new Error('ENOSPC: no space left on device');
        const result = await errorHandler.handleError(resourceError, { component: 'storage' });

        expect(result.handled).toBe(true);
        expect(result.shouldRetry).toBe(true);
        expect(result.degradationMode).toBe('cleanup_old_files');
      });

      it('should categorize authentication errors correctly', async () => {
        const authError = new Error('Unauthorized: invalid token');
        const result = await errorHandler.handleError(authError, { component: 'instagram' });

        expect(result.handled).toBe(true);
        expect(result.shouldRetry).toBe(false);
        expect(result.shouldNotify).toBe(true); // Critical severity
      });
    });

    describe('Error Severity Assessment', () => {
      it('should assign critical severity to authentication errors', async () => {
        const authError = new ExternalApiError('Instagram', 'HTTP 401: Unauthorized');
        await errorHandler.handleError(authError);

        const recentErrors = errorHandler.getRecentErrors(1);
        expect(recentErrors).toHaveLength(1);
        expect(recentErrors[0]?.severity).toBe(ErrorSeverity.CRITICAL);
      });

      it('should assign medium severity to rate limit errors', async () => {
        const rateLimitError = new ExternalApiError('Dribbble', 'HTTP 429: Rate limit exceeded');
        await errorHandler.handleError(rateLimitError);

        const recentErrors = errorHandler.getRecentErrors(1);
        expect(recentErrors).toHaveLength(1);
        expect(recentErrors[0]?.severity).toBe(ErrorSeverity.MEDIUM);
      });

      it('should assign low severity to not found errors', async () => {
        const notFoundError = new NotFoundError('Post', '123');
        await errorHandler.handleError(notFoundError);

        const recentErrors = errorHandler.getRecentErrors(1);
        expect(recentErrors).toHaveLength(1);
        expect(recentErrors[0]?.severity).toBe(ErrorSeverity.LOW);
      });
    });

    describe('Notification Logic', () => {
      beforeEach(() => {
        // Set production environment for notification testing
        process.env.NODE_ENV = 'production';
      });

      afterEach(() => {
        process.env.NODE_ENV = 'test';
      });

      it('should send notifications for critical errors', async () => {
        const criticalError = new Error('System failure: database connection lost');
        await errorHandler.handleError(criticalError, { component: 'database' });

        expect(mockNotificationService.sendCriticalAlert).toHaveBeenCalledWith(
          expect.stringContaining('CRITICAL ERROR'),
          expect.stringContaining('System failure'),
          expect.any(Object)
        );
      });

      it('should send notifications for repeated errors', async () => {
        const repeatedError = new ExternalApiError('Dribbble', 'Connection timeout');
        
        // Generate 5 similar errors to trigger notification
        for (let i = 0; i < 5; i++) {
          await errorHandler.handleError(repeatedError, { component: 'dribbble' });
        }

        expect(mockNotificationService.sendCriticalAlert).toHaveBeenCalled();
      });

      it('should not send notifications for low severity errors in development', async () => {
        process.env.NODE_ENV = 'development';
        
        const lowSeverityError = new ValidationError('Invalid format');
        await errorHandler.handleError(lowSeverityError);

        expect(mockNotificationService.sendCriticalAlert).not.toHaveBeenCalled();
      });
    });

    describe('Error Statistics', () => {
      it('should track error statistics correctly', async () => {
        const errors = [
          new ExternalApiError('Dribbble', 'API error'),
          new ValidationError('Invalid input'),
          new NotFoundError('Resource'),
          new Error('System error')
        ];

        for (const error of errors) {
          await errorHandler.handleError(error);
        }

        const stats = errorHandler.getErrorStats();
        expect(stats.total).toBe(4);
        expect(stats.byCategory[ErrorCategory.API_FAILURE]).toBe(1);
        expect(stats.byCategory[ErrorCategory.VALIDATION]).toBe(1);
        expect(stats.byCategory[ErrorCategory.DATA_INTEGRITY]).toBe(1);
      });

      it('should filter statistics by time window', async () => {
        const error = new Error('Test error');
        await errorHandler.handleError(error);

        const recentStats = errorHandler.getErrorStats(1000); // 1 second
        const oldStats = errorHandler.getErrorStats(0); // No time window

        expect(recentStats.total).toBe(1);
        expect(oldStats.total).toBe(0);
      });
    });
  });

  describe('DegradationService', () => {
    beforeEach(() => {
      degradationService.setNotificationService(mockNotificationService);
      degradationService.setSystemMonitor(systemMonitor);
    });

    describe('Degradation Mode Activation', () => {
      it('should activate degradation mode correctly', async () => {
        await degradationService.activateDegradationMode(
          DegradationMode.SKIP_INGESTION,
          'API failure',
          ['dribbble']
        );

        const state = degradationService.getCurrentState();
        expect(state?.mode).toBe(DegradationMode.SKIP_INGESTION);
        expect(state?.reason).toBe('API failure');
        expect(state?.affectedComponents).toContain('dribbble');
      });

      it('should not downgrade from emergency mode', async () => {
        await degradationService.activateDegradationMode(
          DegradationMode.EMERGENCY_MODE,
          'Critical failure'
        );

        await degradationService.activateDegradationMode(
          DegradationMode.SKIP_INGESTION,
          'Minor issue'
        );

        const state = degradationService.getCurrentState();
        expect(state?.mode).toBe(DegradationMode.EMERGENCY_MODE);
      });

      it('should send notifications for significant degradation', async () => {
        await degradationService.activateDegradationMode(
          DegradationMode.EMERGENCY_MODE,
          'System critical'
        );

        expect(mockNotificationService.sendCriticalAlert).toHaveBeenCalledWith(
          expect.stringContaining('System Degradation'),
          expect.stringContaining('emergency_mode'),
          expect.any(Object)
        );
      });
    });

    describe('Operation Skipping', () => {
      it('should skip operations based on degradation mode', async () => {
        await degradationService.activateDegradationMode(
          DegradationMode.SKIP_INGESTION,
          'API failure'
        );

        expect(degradationService.shouldSkipOperation('ingestion')).toBe(true);
        expect(degradationService.shouldSkipOperation('processing')).toBe(false);
      });

      it('should skip all operations in emergency mode', async () => {
        await degradationService.activateDegradationMode(
          DegradationMode.EMERGENCY_MODE,
          'Critical failure'
        );

        expect(degradationService.shouldSkipOperation('ingestion')).toBe(true);
        expect(degradationService.shouldSkipOperation('processing')).toBe(true);
        expect(degradationService.shouldSkipOperation('publishing')).toBe(true);
      });
    });

    describe('Concurrency Management', () => {
      it('should reduce concurrency in degradation mode', async () => {
        const normalConcurrency = degradationService.getMaxConcurrentJobs();
        
        await degradationService.activateDegradationMode(
          DegradationMode.REDUCE_CONCURRENCY,
          'High memory usage'
        );

        const reducedConcurrency = degradationService.getMaxConcurrentJobs();
        expect(reducedConcurrency).toBeLessThan(normalConcurrency);
      });

      it('should set minimum concurrency in emergency mode', async () => {
        await degradationService.activateDegradationMode(
          DegradationMode.EMERGENCY_MODE,
          'Critical failure'
        );

        expect(degradationService.getMaxConcurrentJobs()).toBe(1);
      });
    });

    describe('Fallback Caption Generation', () => {
      it('should generate fallback captions', () => {
        const caption = degradationService.getFallbackCaption(
          'John Doe',
          'https://dribbble.com/johndoe'
        );

        expect(caption).toContain('John Doe');
        expect(caption).toContain('https://dribbble.com/johndoe');
        expect(caption).toContain('#design');
      });
    });
  });

  describe('SystemMonitor', () => {
    beforeEach(() => {
      systemMonitor.setNotificationService(mockNotificationService);
    });

    describe('Health Checks', () => {
      it('should perform comprehensive health check', async () => {
        const health = await systemMonitor.performHealthCheck();

        expect(health).toHaveProperty('overall');
        expect(health).toHaveProperty('components');
        expect(health).toHaveProperty('timestamp');
        expect(health.components).toHaveProperty('database');
        expect(health.components).toHaveProperty('redis');
        expect(health.components).toHaveProperty('storage');
      });

      it('should calculate overall health correctly', async () => {
        const health = await systemMonitor.performHealthCheck();
        
        // In test environment, most checks should pass
        expect(['healthy', 'degraded', 'unhealthy']).toContain(health.overall);
      });
    });

    describe('System Metrics', () => {
      it('should collect system metrics', async () => {
        const metrics = await systemMonitor.getSystemMetrics();

        expect(metrics).toHaveProperty('memoryUsage');
        expect(metrics).toHaveProperty('storageUsage');
        expect(metrics).toHaveProperty('errorRates');
        expect(metrics).toHaveProperty('apiHealth');

        expect(metrics.memoryUsage).toHaveProperty('percentage');
        expect(metrics.storageUsage).toHaveProperty('percentage');
      });

      it('should track memory usage', async () => {
        const metrics = await systemMonitor.getSystemMetrics();
        
        expect(typeof metrics.memoryUsage.percentage).toBe('number');
        expect(metrics.memoryUsage.percentage).toBeGreaterThanOrEqual(0);
        expect(metrics.memoryUsage.percentage).toBeLessThanOrEqual(100);
      });
    });
  });

  describe('ErrorManagementService', () => {
    beforeEach(async () => {
      await errorManagementService.initialize(mockNotificationService);
    });

    afterEach(async () => {
      await errorManagementService.shutdown();
    });

    describe('Initialization', () => {
      it('should initialize all components', async () => {
        const stats = await errorManagementService.getErrorManagementStats();
        expect(stats.isInitialized).toBe(true);
      });
    });

    describe('Error Handling Integration', () => {
      it('should handle errors through integrated system', async () => {
        const error = new ExternalApiError('Dribbble', 'Connection failed');
        const result = await errorManagementService.handleError(error, {
          component: 'dribbble',
          operation: 'fetch_shots'
        });

        expect(result.handled).toBe(true);
        expect(result.degradationTriggered).toBe(true);
        expect(result.degradationMode).toBe(DegradationMode.SKIP_INGESTION);
      });

      it('should prevent retries when operations are skipped', async () => {
        // First trigger degradation
        const error = new ExternalApiError('Dribbble', 'API failure');
        await errorManagementService.handleError(error, {
          component: 'dribbble',
          operation: 'ingestion'
        });

        // Then try another operation that should be skipped
        const result = await errorManagementService.handleError(
          new Error('Another error'),
          { operation: 'ingestion' }
        );

        expect(result.shouldRetry).toBe(false);
      });
    });

    describe('System Status', () => {
      it('should provide comprehensive system status', async () => {
        const status = await errorManagementService.getSystemStatus();

        expect(status).toHaveProperty('healthy');
        expect(status).toHaveProperty('degradationMode');
        expect(status).toHaveProperty('errorStats');
        expect(status).toHaveProperty('systemMetrics');
      });

      it('should reflect degradation in system status', async () => {
        await errorManagementService.triggerDegradationMode(
          DegradationMode.EMERGENCY_MODE,
          'Test degradation'
        );

        const status = await errorManagementService.getSystemStatus();
        expect(status.healthy).toBe(false);
        expect(status.degradationMode).toBe(DegradationMode.EMERGENCY_MODE);
      });
    });

    describe('Manual Operations', () => {
      it('should allow manual degradation triggering', async () => {
        await errorManagementService.triggerDegradationMode(
          DegradationMode.REDUCE_CONCURRENCY,
          'Manual test',
          ['processing']
        );

        const status = await errorManagementService.getSystemStatus();
        expect(status.degradationMode).toBe(DegradationMode.REDUCE_CONCURRENCY);
      });

      it('should allow manual recovery attempts', async () => {
        await errorManagementService.triggerDegradationMode(
          DegradationMode.SKIP_INGESTION,
          'Test'
        );

        // Mock successful recovery conditions
        jest.spyOn(systemMonitor, 'forceHealthCheck').mockResolvedValue({
          overall: 'healthy',
          components: {
            database: { status: 'healthy', lastChecked: new Date() },
            redis: { status: 'healthy', lastChecked: new Date() },
            storage: { status: 'healthy', lastChecked: new Date() },
            memory: { status: 'healthy', lastChecked: new Date() },
            dribbbleApi: { status: 'healthy', lastChecked: new Date() },
            instagramApi: { status: 'healthy', lastChecked: new Date() },
            aiService: { status: 'healthy', lastChecked: new Date() }
          },
          timestamp: new Date()
        });

        const recovered = await errorManagementService.attemptRecovery();
        expect(recovered).toBe(true);

        const status = await errorManagementService.getSystemStatus();
        expect(status.degradationMode).toBe(DegradationMode.NORMAL);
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

    it('should handle cascading failures correctly', async () => {
      // Simulate multiple API failures
      const errors = [
        new ExternalApiError('Dribbble', 'Connection timeout'),
        new ExternalApiError('Instagram', 'Rate limit exceeded'),
        new ExternalApiError('OpenAI', 'Service unavailable')
      ];

      for (const error of errors) {
        await errorManagementService.handleError(error, {
          component: error.message.toLowerCase().includes('dribbble') ? 'dribbble' :
                    error.message.toLowerCase().includes('instagram') ? 'instagram' : 'ai_service'
        });
      }

      const status = await errorManagementService.getSystemStatus();
      expect(status.errorStats.total).toBe(3);
      expect(status.healthy).toBe(false);
    });

    it('should recover from degradation when conditions improve', async () => {
      // Trigger degradation
      await errorManagementService.triggerDegradationMode(
        DegradationMode.USE_FALLBACK_CAPTIONS,
        'AI service failure'
      );

      // Mock recovery conditions
      jest.spyOn(systemMonitor, 'forceHealthCheck').mockResolvedValue({
        overall: 'healthy',
        components: {
          database: { status: 'healthy', lastChecked: new Date() },
          redis: { status: 'healthy', lastChecked: new Date() },
          storage: { status: 'healthy', lastChecked: new Date() },
          memory: { status: 'healthy', lastChecked: new Date() },
          dribbbleApi: { status: 'healthy', lastChecked: new Date() },
          instagramApi: { status: 'healthy', lastChecked: new Date() },
          aiService: { status: 'healthy', lastChecked: new Date() }
        },
        timestamp: new Date()
      });

      const recovered = await errorManagementService.attemptRecovery();
      expect(recovered).toBe(true);

      const finalStatus = await errorManagementService.getSystemStatus();
      expect(finalStatus.degradationMode).toBe(DegradationMode.NORMAL);
    });
  });
});