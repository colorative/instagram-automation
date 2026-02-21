import { errorHandler, ErrorContext, ErrorCategory, ErrorSeverity } from './error-handler';
import { systemMonitor, SystemMonitor } from './system-monitor';
import { degradationService, DegradationService, DegradationMode } from './degradation-service';
import { errorReportingService, ErrorReportingService } from './error-reporting';
import { NotificationService } from './notification-service';
import { logger } from '../utils/logger';
import { AppError, ExternalApiError } from '../types';

export interface ErrorManagementConfig {
  enableSystemMonitoring: boolean;
  enableAutoDegradation: boolean;
  enableAutoRecovery: boolean;
  monitoringIntervalMs: number;
  errorThresholds: {
    criticalErrorsPerHour: number;
    apiFailuresPerHour: number;
    memoryUsagePercent: number;
    storageUsagePercent: number;
  };
}

export interface SystemStatus {
  healthy: boolean;
  degradationMode: DegradationMode;
  errorStats: {
    total: number;
    critical: number;
    byCategory: Record<ErrorCategory, number>;
  };
  systemMetrics: {
    memoryUsage: { used: number; total: number; percentage: number };
    storageUsage: { used: number; available: number; percentage: number };
    apiHealth: Record<string, boolean>;
  };
  lastHealthCheck?: Date;
}

/**
 * Centralized error management service that coordinates all error handling components
 */
export class ErrorManagementService {
  private notificationService?: NotificationService;
  private config: ErrorManagementConfig;
  private initialized = false;

  constructor() {
    this.config = {
      enableSystemMonitoring: true,
      enableAutoDegradation: true,
      enableAutoRecovery: true,
      monitoringIntervalMs: 60000, // 1 minute
      errorThresholds: {
        criticalErrorsPerHour: 5,
        apiFailuresPerHour: 20,
        memoryUsagePercent: 85,
        storageUsagePercent: 85
      }
    };
  }

  /**
   * Initialize the error management system
   */
  async initialize(notificationService: NotificationService): Promise<void> {
    if (this.initialized) {
      logger.warn('Error management service already initialized');
      return;
    }

    this.notificationService = notificationService;

    // Set up component dependencies
    errorHandler.setNotificationService(notificationService);
    systemMonitor.setNotificationService(notificationService);
    degradationService.setNotificationService(notificationService);
    degradationService.setSystemMonitor(systemMonitor);
    errorReportingService.setNotificationService(notificationService);

    // Start system monitoring if enabled
    if (this.config.enableSystemMonitoring) {
      systemMonitor.startMonitoring();
    }

    // Set up error threshold monitoring
    this.setupErrorThresholdMonitoring();

    // Set up daily error reporting
    this.setupDailyErrorReporting();

    this.initialized = true;
    logger.info('Error management service initialized', { config: this.config });
  }

  /**
   * Update configuration
   */
  updateConfig(config: Partial<ErrorManagementConfig>): void {
    this.config = { ...this.config, ...config };
    logger.info('Error management configuration updated', { config });
  }

  /**
   * Handle an error through the centralized system
   */
  async handleError(
    error: Error | AppError,
    context: ErrorContext = {}
  ): Promise<{
    handled: boolean;
    shouldRetry: boolean;
    degradationTriggered: boolean;
    degradationMode?: DegradationMode;
  }> {
    try {
      // Process error through error handler
      const handlingResult = await errorHandler.handleError(error, context);

      // Check if degradation should be triggered
      let degradationTriggered = false;
      let degradationMode: DegradationMode | undefined;

      if (this.config.enableAutoDegradation) {
        const degradationResult = await this.evaluateDegradationNeed(error, context);
        if (degradationResult.shouldDegrade) {
          await degradationService.activateDegradationMode(
            degradationResult.mode,
            degradationResult.reason,
            degradationResult.affectedComponents
          );
          degradationTriggered = true;
          degradationMode = degradationResult.mode;
        }
      }

      const result = {
        handled: handlingResult.handled,
        shouldRetry: handlingResult.shouldRetry && !degradationService.shouldSkipOperation(context.operation || ''),
        degradationTriggered,
        ...(degradationMode && { degradationMode })
      };

      return result;

    } catch (handlingError) {
      logger.error('Error management failed', {
        originalError: error.message,
        handlingError: handlingError instanceof Error ? handlingError.message : String(handlingError)
      });

      return {
        handled: false,
        shouldRetry: false,
        degradationTriggered: false
      };
    }
  }

  /**
   * Get current system status
   */
  async getSystemStatus(): Promise<SystemStatus> {
    try {
      const [errorStats, systemMetrics, healthCheck] = await Promise.all([
        this.getErrorStats(),
        this.getSystemMetrics(),
        systemMonitor.getLastHealthCheck()
      ]);

      const degradationState = degradationService.getCurrentState();

      const status: SystemStatus = {
        healthy: !degradationService.isInDegradationMode() && 
                (healthCheck?.overall === 'healthy' || healthCheck?.overall === 'degraded'),
        degradationMode: degradationState?.mode || DegradationMode.NORMAL,
        errorStats,
        systemMetrics
      };

      if (healthCheck?.timestamp) {
        status.lastHealthCheck = healthCheck.timestamp;
      }

      return status;

    } catch (error) {
      logger.error('Failed to get system status', {
        error: error instanceof Error ? error.message : String(error)
      });

      return {
        healthy: false,
        degradationMode: DegradationMode.EMERGENCY_MODE,
        errorStats: { total: 0, critical: 0, byCategory: {} as Record<ErrorCategory, number> },
        systemMetrics: { 
          memoryUsage: { used: 0, total: 0, percentage: 0 },
          storageUsage: { used: 0, available: 0, percentage: 0 },
          apiHealth: {} 
        },
      };
    }
  }

  /**
   * Force system health check
   */
  async performHealthCheck(): Promise<void> {
    try {
      await systemMonitor.performHealthCheck();
      
      // Check if recovery is possible
      if (this.config.enableAutoRecovery && degradationService.isInDegradationMode()) {
        await degradationService.attemptRecovery();
      }

    } catch (error) {
      logger.error('Health check failed', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Manually trigger degradation mode
   */
  async triggerDegradationMode(
    mode: DegradationMode,
    reason: string,
    affectedComponents: string[] = []
  ): Promise<void> {
    await degradationService.activateDegradationMode(mode, reason, affectedComponents, false);
  }

  /**
   * Manually attempt recovery
   */
  async attemptRecovery(): Promise<boolean> {
    return degradationService.attemptRecovery();
  }

  /**
   * Get error statistics
   */
  private async getErrorStats(): Promise<{
    total: number;
    critical: number;
    byCategory: Record<ErrorCategory, number>;
  }> {
    const stats = errorHandler.getErrorStats();
    return {
      total: stats.total,
      critical: stats.bySeverity.critical || 0,
      byCategory: stats.byCategory
    };
  }

  /**
   * Get system metrics
   */
  private async getSystemMetrics(): Promise<{
    memoryUsage: { used: number; total: number; percentage: number };
    storageUsage: { used: number; available: number; percentage: number };
    apiHealth: Record<string, boolean>;
  }> {
    try {
      const metrics = await systemMonitor.getSystemMetrics();
      return {
        memoryUsage: {
          used: metrics.memoryUsage.used,
          total: metrics.memoryUsage.total,
          percentage: metrics.memoryUsage.percentage
        },
        storageUsage: metrics.storageUsage,
        apiHealth: metrics.apiHealth
      };
    } catch (error) {
      return {
        memoryUsage: { used: 0, total: 0, percentage: 0 },
        storageUsage: { used: 0, available: 0, percentage: 0 },
        apiHealth: {}
      };
    }
  }

  /**
   * Evaluate if degradation mode should be triggered
   */
  private async evaluateDegradationNeed(
    error: Error | AppError,
    context: ErrorContext
  ): Promise<{
    shouldDegrade: boolean;
    mode: DegradationMode;
    reason: string;
    affectedComponents: string[];
  }> {
    // Don't trigger degradation if already in emergency mode
    const currentState = degradationService.getCurrentState();
    if (currentState?.mode === DegradationMode.EMERGENCY_MODE) {
      return { shouldDegrade: false, mode: DegradationMode.NORMAL, reason: '', affectedComponents: [] };
    }

    // Check for specific error patterns
    if (error instanceof ExternalApiError) {
      return this.evaluateApiFailureDegradation(error, context);
    }

    // Check system resource constraints
    try {
      const metrics = await systemMonitor.getSystemMetrics();
      
      if (metrics.memoryUsage.percentage > this.config.errorThresholds.memoryUsagePercent) {
        return {
          shouldDegrade: true,
          mode: DegradationMode.REDUCE_CONCURRENCY,
          reason: `Memory usage at ${metrics.memoryUsage.percentage}%`,
          affectedComponents: ['processing', 'queue_workers']
        };
      }

      if (metrics.storageUsage.percentage > this.config.errorThresholds.storageUsagePercent) {
        return {
          shouldDegrade: true,
          mode: DegradationMode.CLEANUP_OLD_FILES,
          reason: `Storage usage at ${metrics.storageUsage.percentage}%`,
          affectedComponents: ['storage', 'file_management']
        };
      }
    } catch (metricsError) {
      logger.error('Failed to get metrics for degradation evaluation', {
        error: metricsError instanceof Error ? metricsError.message : String(metricsError)
      });
    }

    // Check error rate thresholds
    const errorStats = errorHandler.getErrorStats(60 * 60 * 1000); // Last hour
    
    if (errorStats.bySeverity.critical >= this.config.errorThresholds.criticalErrorsPerHour) {
      return {
        shouldDegrade: true,
        mode: DegradationMode.EMERGENCY_MODE,
        reason: `${errorStats.bySeverity.critical} critical errors in the last hour`,
        affectedComponents: ['all_systems']
      };
    }

    return { shouldDegrade: false, mode: DegradationMode.NORMAL, reason: '', affectedComponents: [] };
  }

  /**
   * Evaluate degradation for API failures
   */
  private evaluateApiFailureDegradation(
    error: ExternalApiError,
    context: ErrorContext
  ): {
    shouldDegrade: boolean;
    mode: DegradationMode;
    reason: string;
    affectedComponents: string[];
  } {
    const service = error.message.toLowerCase();

    if (service.includes('dribbble')) {
      return {
        shouldDegrade: true,
        mode: DegradationMode.SKIP_INGESTION,
        reason: `Dribbble API failure: ${error.message}`,
        affectedComponents: ['ingestion', 'dribbble_client']
      };
    }

    if (service.includes('instagram')) {
      return {
        shouldDegrade: true,
        mode: DegradationMode.QUEUE_FOR_RETRY,
        reason: `Instagram API failure: ${error.message}`,
        affectedComponents: ['publishing', 'instagram_client']
      };
    }

    if (service.includes('openai') || service.includes('ai')) {
      return {
        shouldDegrade: true,
        mode: DegradationMode.USE_FALLBACK_CAPTIONS,
        reason: `AI service failure: ${error.message}`,
        affectedComponents: ['caption_generation', 'ai_service']
      };
    }

    return { shouldDegrade: false, mode: DegradationMode.NORMAL, reason: '', affectedComponents: [] };
  }

  /**
   * Set up daily error reporting
   */
  private setupDailyErrorReporting(): void {
    // Send daily error report at 9 AM
    const now = new Date();
    const nextReport = new Date();
    nextReport.setHours(9, 0, 0, 0);
    
    // If it's already past 9 AM today, schedule for tomorrow
    if (nextReport <= now) {
      nextReport.setDate(nextReport.getDate() + 1);
    }

    const msUntilNextReport = nextReport.getTime() - now.getTime();

    setTimeout(() => {
      // Send initial report
      errorReportingService.sendDailyErrorReport().catch(error => {
        logger.error('Failed to send daily error report', {
          error: error instanceof Error ? error.message : String(error)
        });
      });

      // Set up daily interval (24 hours)
      setInterval(async () => {
        try {
          await errorReportingService.sendDailyErrorReport();
        } catch (error) {
          logger.error('Failed to send daily error report', {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }, 24 * 60 * 60 * 1000);

    }, msUntilNextReport);

    logger.info('Daily error reporting scheduled', {
      nextReportAt: nextReport.toISOString()
    });
  }

  /**
   * Set up periodic error threshold monitoring
   */
  private setupErrorThresholdMonitoring(): void {
    setInterval(async () => {
      try {
        const errorStats = errorHandler.getErrorStats(60 * 60 * 1000); // Last hour
        
        // Check API failure threshold
        const apiFailures = (errorStats.byCategory[ErrorCategory.API_FAILURE] || 0);
        if (apiFailures >= this.config.errorThresholds.apiFailuresPerHour) {
          logger.warn('API failure threshold exceeded', {
            failures: apiFailures,
            threshold: this.config.errorThresholds.apiFailuresPerHour
          });

          if (this.notificationService) {
            await this.notificationService.sendCriticalAlert(
              'High API Failure Rate',
              `${apiFailures} API failures detected in the last hour (threshold: ${this.config.errorThresholds.apiFailuresPerHour})`,
              { errorStats, timestamp: new Date().toISOString() }
            );
          }
        }

      } catch (error) {
        logger.error('Error threshold monitoring failed', {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }, this.config.monitoringIntervalMs);
  }

  /**
   * Shutdown the error management system
   */
  async shutdown(): Promise<void> {
    if (!this.initialized) {
      return;
    }

    logger.info('Shutting down error management service');

    // Stop system monitoring
    systemMonitor.stopMonitoring();

    // Clear any pending recovery timers
    await degradationService.attemptRecovery();

    this.initialized = false;
    logger.info('Error management service shut down');
  }

  /**
   * Get comprehensive error management statistics
   */
  async getErrorManagementStats(): Promise<{
    errorStats: ReturnType<typeof errorHandler.getErrorStats>;
    degradationStats: ReturnType<typeof degradationService.getDegradationStats>;
    systemHealth: {
      memoryUsage: { used: number; total: number; percentage: number };
      storageUsage: { used: number; available: number; percentage: number };
      errorRates: { last1Hour: number; last24Hours: number; criticalErrors: number };
      apiHealth: { dribbble: boolean; instagram: boolean; aiService: boolean };
    };
    isInitialized: boolean;
    config: ErrorManagementConfig;
  }> {
    const [errorStats, systemHealth] = await Promise.all([
      errorHandler.getErrorStats(),
      systemMonitor.getSystemMetrics().catch(() => ({
        memoryUsage: { used: 0, total: 0, percentage: 0, heapUsed: 0, heapTotal: 0, external: 0 },
        storageUsage: { used: 0, available: 0, percentage: 0 },
        errorRates: { last1Hour: 0, last24Hours: 0, criticalErrors: 0 },
        apiHealth: { dribbble: false, instagram: false, aiService: false },
        performance: { cpuUsage: 0, loadAverage: [0, 0, 0], uptime: 0, eventLoopDelay: 0 },
        network: { activeConnections: 0, requestsPerMinute: 0, averageResponseTime: 0 }
      }))
    ]);

    return {
      errorStats,
      degradationStats: degradationService.getDegradationStats(),
      systemHealth: {
        memoryUsage: {
          used: systemHealth.memoryUsage.used,
          total: systemHealth.memoryUsage.total,
          percentage: systemHealth.memoryUsage.percentage
        },
        storageUsage: systemHealth.storageUsage,
        errorRates: systemHealth.errorRates,
        apiHealth: systemHealth.apiHealth
      },
      isInitialized: this.initialized,
      config: this.config
    };
  }

  /**
   * Generate error report for a specific time period
   */
  async generateErrorReport(startTime: Date, endTime?: Date): Promise<any> {
    return errorReportingService.generateErrorReport(startTime, endTime);
  }

  /**
   * Get error analytics
   */
  async getErrorAnalytics(timeRangeMs?: number): Promise<any> {
    return errorReportingService.generateErrorAnalytics(timeRangeMs);
  }

  /**
   * Get recent error reports
   */
  getRecentErrorReports(limit?: number): any[] {
    return errorReportingService.getRecentReports(limit);
  }

  /**
   * Get specific error report by ID
   */
  getErrorReport(reportId: string): any {
    return errorReportingService.getErrorReport(reportId);
  }
}

// Export singleton instance
export const errorManagementService = new ErrorManagementService();