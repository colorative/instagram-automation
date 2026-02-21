import { logger } from '../utils/logger';
import { errorHandler, ErrorCategory } from './error-handler';
import { NotificationService } from './notification-service';
import { SystemMonitor } from './system-monitor';

export enum DegradationMode {
  NORMAL = 'normal',
  SKIP_INGESTION = 'skip_ingestion',
  QUEUE_FOR_RETRY = 'queue_for_retry',
  USE_FALLBACK_CAPTIONS = 'use_fallback_captions',
  CLEANUP_OLD_FILES = 'cleanup_old_files',
  REDUCE_CONCURRENCY = 'reduce_concurrency',
  SKIP_CORRUPTED_CONTENT = 'skip_corrupted_content',
  DISABLE_NON_CRITICAL_FEATURES = 'disable_non_critical_features',
  READ_ONLY_MODE = 'read_only_mode',
  EMERGENCY_MODE = 'emergency_mode'
}

export interface DegradationState {
  mode: DegradationMode;
  reason: string;
  activatedAt: Date;
  affectedComponents: string[];
  recoveryActions: string[];
  autoRecovery: boolean;
  recoveryCheckInterval?: number;
}

export interface DegradationConfig {
  maxConcurrentJobs: number;
  fallbackCaptionTemplate: string;
  storageCleanupThresholdPercent: number;
  memoryThresholdPercent: number;
  autoRecoveryEnabled: boolean;
  recoveryCheckIntervalMs: number;
}

export class DegradationService {
  private currentState: DegradationState | null = null;
  private notificationService?: NotificationService;
  private systemMonitor?: SystemMonitor;
  private recoveryTimer: NodeJS.Timeout | null = null;
  private config: DegradationConfig;

  constructor() {
    this.config = {
      maxConcurrentJobs: 5,
      fallbackCaptionTemplate: 'Beautiful design by {authorName}. Check out more amazing work at {authorUrl} #design #inspiration #dribbble',
      storageCleanupThresholdPercent: 85,
      memoryThresholdPercent: 85,
      autoRecoveryEnabled: true,
      recoveryCheckIntervalMs: 300000 // 5 minutes
    };
  }

  /**
   * Set notification service for alerts
   */
  setNotificationService(notificationService: NotificationService): void {
    this.notificationService = notificationService;
  }

  /**
   * Set system monitor for health checks
   */
  setSystemMonitor(systemMonitor: SystemMonitor): void {
    this.systemMonitor = systemMonitor;
  }

  /**
   * Update degradation configuration
   */
  updateConfig(config: Partial<DegradationConfig>): void {
    this.config = { ...this.config, ...config };
    logger.info('Degradation service configuration updated', { config });
  }

  /**
   * Activate degradation mode
   */
  async activateDegradationMode(
    mode: DegradationMode,
    reason: string,
    affectedComponents: string[] = [],
    autoRecovery: boolean = true
  ): Promise<void> {
    // Don't downgrade from emergency mode unless explicitly requested
    if (this.currentState?.mode === DegradationMode.EMERGENCY_MODE && 
        mode !== DegradationMode.EMERGENCY_MODE && 
        mode !== DegradationMode.NORMAL) {
      logger.warn('Ignoring degradation mode change while in emergency mode', {
        currentMode: this.currentState.mode,
        requestedMode: mode
      });
      return;
    }

    const previousState = this.currentState;
    
    this.currentState = {
      mode,
      reason,
      activatedAt: new Date(),
      affectedComponents,
      recoveryActions: this.getRecoveryActions(mode),
      autoRecovery
    };

    logger.warn(`Degradation mode activated: ${mode}`, {
      reason,
      affectedComponents,
      autoRecovery,
      previousMode: previousState?.mode || 'normal'
    });

    // Send notification for significant degradation
    if (this.shouldNotifyDegradation(mode, previousState?.mode)) {
      await this.sendDegradationNotification();
    }

    // Execute immediate degradation actions
    await this.executeDegradationActions(mode);

    // Set up auto-recovery if enabled
    if (autoRecovery && this.config.autoRecoveryEnabled) {
      this.scheduleRecoveryCheck();
    }
  }

  /**
   * Attempt to recover from degradation mode
   */
  async attemptRecovery(): Promise<boolean> {
    if (!this.currentState || this.currentState.mode === DegradationMode.NORMAL) {
      return true;
    }

    logger.info('Attempting recovery from degradation mode', {
      currentMode: this.currentState.mode,
      reason: this.currentState.reason
    });

    try {
      // Check if conditions for recovery are met
      const canRecover = await this.checkRecoveryConditions();
      
      if (canRecover) {
        const previousMode = this.currentState.mode;
        this.currentState = null;
        
        if (this.recoveryTimer) {
          clearTimeout(this.recoveryTimer);
          this.recoveryTimer = null;
        }

        logger.info(`Successfully recovered from degradation mode: ${previousMode}`);
        
        // Send recovery notification
        if (this.notificationService) {
          await this.notificationService.sendCriticalAlert(
            'System Recovery',
            `System has recovered from degradation mode: ${previousMode}`,
            { recoveredAt: new Date().toISOString(), previousMode }
          );
        }

        return true;
      } else {
        logger.info('Recovery conditions not yet met, continuing in degradation mode');
        
        // Schedule next recovery check
        if (this.currentState.autoRecovery && this.config.autoRecoveryEnabled) {
          this.scheduleRecoveryCheck();
        }
        
        return false;
      }
    } catch (error) {
      logger.error('Recovery attempt failed', {
        error: error instanceof Error ? error.message : String(error),
        currentMode: this.currentState?.mode
      });
      
      // Schedule next recovery check
      if (this.currentState?.autoRecovery && this.config.autoRecoveryEnabled) {
        this.scheduleRecoveryCheck();
      }
      
      return false;
    }
  }

  /**
   * Get current degradation state
   */
  getCurrentState(): DegradationState | null {
    return this.currentState;
  }

  /**
   * Check if system is in degradation mode
   */
  isInDegradationMode(): boolean {
    return this.currentState !== null && this.currentState.mode !== DegradationMode.NORMAL;
  }

  /**
   * Get fallback caption for AI service failures
   */
  getFallbackCaption(authorName: string, authorUrl: string): string {
    return this.config.fallbackCaptionTemplate
      .replace('{authorName}', authorName)
      .replace('{authorUrl}', authorUrl);
  }

  /**
   * Get maximum concurrent jobs based on current mode
   */
  getMaxConcurrentJobs(): number {
    if (!this.currentState) {
      return this.config.maxConcurrentJobs;
    }

    switch (this.currentState.mode) {
      case DegradationMode.REDUCE_CONCURRENCY:
        return Math.max(1, Math.floor(this.config.maxConcurrentJobs / 2));
      case DegradationMode.EMERGENCY_MODE:
        return 1;
      default:
        return this.config.maxConcurrentJobs;
    }
  }

  /**
   * Check if operation should be skipped based on current mode
   */
  shouldSkipOperation(operation: string): boolean {
    if (!this.currentState) {
      return false;
    }

    switch (this.currentState.mode) {
      case DegradationMode.SKIP_INGESTION:
        return operation === 'ingestion';
      case DegradationMode.SKIP_CORRUPTED_CONTENT:
        return operation === 'corrupted_content_processing';
      case DegradationMode.DISABLE_NON_CRITICAL_FEATURES:
        return ['analytics', 'metrics_collection', 'background_cleanup'].includes(operation);
      case DegradationMode.READ_ONLY_MODE:
        return ['ingestion', 'processing', 'publishing', 'file_operations'].includes(operation);
      case DegradationMode.EMERGENCY_MODE:
        return ['ingestion', 'processing', 'publishing', 'analytics', 'cleanup'].includes(operation);
      default:
        return false;
    }
  }

  /**
   * Check if feature should be disabled based on current mode
   */
  shouldDisableFeature(feature: string): boolean {
    if (!this.currentState) {
      return false;
    }

    switch (this.currentState.mode) {
      case DegradationMode.DISABLE_NON_CRITICAL_FEATURES:
        return ['detailed_analytics', 'performance_metrics', 'debug_logging'].includes(feature);
      case DegradationMode.READ_ONLY_MODE:
        return ['content_modification', 'settings_update', 'user_management'].includes(feature);
      case DegradationMode.EMERGENCY_MODE:
        return !['health_check', 'error_reporting', 'basic_monitoring'].includes(feature);
      default:
        return false;
    }
  }

  /**
   * Execute immediate actions for degradation mode
   */
  private async executeDegradationActions(mode: DegradationMode): Promise<void> {
    switch (mode) {
      case DegradationMode.CLEANUP_OLD_FILES:
        await this.executeStorageCleanup();
        break;
      
      case DegradationMode.REDUCE_CONCURRENCY:
        await this.reduceSystemLoad();
        break;
      
      case DegradationMode.EMERGENCY_MODE:
        await this.executeEmergencyActions();
        break;
      
      default:
        // No immediate actions required for other modes
        break;
    }
  }

  /**
   * Execute storage cleanup
   */
  private async executeStorageCleanup(): Promise<void> {
    try {
      logger.info('Executing storage cleanup due to degradation mode');
      
      // This would typically call your cleanup service
      // For now, we'll log the action
      logger.info('Storage cleanup would be executed here');
      
      // TODO: Implement actual cleanup logic
      // Example: await cleanupService.cleanupOldFiles();
      
    } catch (error) {
      logger.error('Storage cleanup failed', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Reduce system load
   */
  private async reduceSystemLoad(): Promise<void> {
    try {
      logger.info('Reducing system load due to degradation mode');
      
      // This would typically:
      // - Reduce queue worker concurrency
      // - Pause non-critical background tasks
      // - Implement request throttling
      
      logger.info('System load reduction would be implemented here');
      
    } catch (error) {
      logger.error('System load reduction failed', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Execute emergency actions
   */
  private async executeEmergencyActions(): Promise<void> {
    try {
      logger.error('Executing emergency actions - system in critical state');
      
      // Emergency actions would include:
      // - Stop all non-essential services
      // - Preserve critical data
      // - Send immediate alerts
      
      if (this.notificationService) {
        await this.notificationService.sendCriticalAlert(
          'EMERGENCY MODE ACTIVATED',
          'System has entered emergency mode due to critical failures. All non-essential operations have been suspended.',
          { activatedAt: new Date().toISOString() }
        );
      }
      
    } catch (error) {
      logger.error('Emergency actions failed', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Check if recovery conditions are met
   */
  private async checkRecoveryConditions(): Promise<boolean> {
    if (!this.currentState || !this.systemMonitor) {
      return false;
    }

    try {
      const health = await this.systemMonitor.forceHealthCheck();
      const metrics = await this.systemMonitor.getSystemMetrics();

      switch (this.currentState.mode) {
        case DegradationMode.SKIP_INGESTION:
          // Can recover if external APIs are healthy
          return health.components.dribbbleApi.status === 'healthy';
        
        case DegradationMode.QUEUE_FOR_RETRY:
          // Can recover if Instagram API is healthy
          return health.components.instagramApi.status === 'healthy';
        
        case DegradationMode.USE_FALLBACK_CAPTIONS:
          // Can recover if AI service is healthy
          return health.components.aiService.status === 'healthy';
        
        case DegradationMode.CLEANUP_OLD_FILES:
          // Can recover if storage usage is below threshold
          return metrics.storageUsage.percentage < this.config.storageCleanupThresholdPercent;
        
        case DegradationMode.REDUCE_CONCURRENCY:
          // Can recover if memory usage is below threshold
          return metrics.memoryUsage.percentage < this.config.memoryThresholdPercent;
        
        case DegradationMode.SKIP_CORRUPTED_CONTENT:
          // Can recover if error rates are low
          return metrics.errorRates.last1Hour < 10;
        
        case DegradationMode.EMERGENCY_MODE:
          // Can only recover if overall system health is good
          return health.overall === 'healthy';
        
        default:
          return true;
      }
    } catch (error) {
      logger.error('Recovery condition check failed', {
        error: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  }

  /**
   * Schedule next recovery check
   */
  private scheduleRecoveryCheck(): void {
    if (this.recoveryTimer) {
      clearTimeout(this.recoveryTimer);
    }

    this.recoveryTimer = setTimeout(async () => {
      await this.attemptRecovery();
    }, this.config.recoveryCheckIntervalMs);
  }

  /**
   * Get recovery actions for a degradation mode
   */
  private getRecoveryActions(mode: DegradationMode): string[] {
    switch (mode) {
      case DegradationMode.SKIP_INGESTION:
        return ['Check Dribbble API status', 'Verify API credentials', 'Test network connectivity'];
      
      case DegradationMode.QUEUE_FOR_RETRY:
        return ['Check Instagram API status', 'Verify API credentials', 'Check rate limits'];
      
      case DegradationMode.USE_FALLBACK_CAPTIONS:
        return ['Check AI service status', 'Verify API credentials', 'Test service connectivity'];
      
      case DegradationMode.CLEANUP_OLD_FILES:
        return ['Monitor storage usage', 'Clean up old files', 'Check disk space'];
      
      case DegradationMode.REDUCE_CONCURRENCY:
        return ['Monitor memory usage', 'Check for memory leaks', 'Restart services if needed'];
      
      case DegradationMode.SKIP_CORRUPTED_CONTENT:
        return ['Investigate data corruption', 'Check database integrity', 'Validate file systems'];
      
      case DegradationMode.DISABLE_NON_CRITICAL_FEATURES:
        return ['Monitor system resources', 'Check service health', 'Gradually re-enable features'];
      
      case DegradationMode.READ_ONLY_MODE:
        return ['Investigate system instability', 'Check all service health', 'Verify data integrity'];
      
      case DegradationMode.EMERGENCY_MODE:
        return ['Full system health check', 'Investigate critical failures', 'Manual intervention required'];
      
      default:
        return [];
    }
  }

  /**
   * Check if degradation should trigger notification
   */
  private shouldNotifyDegradation(
    newMode: DegradationMode,
    previousMode?: DegradationMode
  ): boolean {
    // Always notify for emergency mode
    if (newMode === DegradationMode.EMERGENCY_MODE) {
      return true;
    }

    // Notify if this is the first degradation
    if (!previousMode || previousMode === DegradationMode.NORMAL) {
      return true;
    }

    // Notify if degradation is getting worse
    const severity = this.getDegradationSeverity(newMode);
    const previousSeverity = this.getDegradationSeverity(previousMode);
    
    return severity > previousSeverity;
  }

  /**
   * Get degradation severity level
   */
  private getDegradationSeverity(mode: DegradationMode): number {
    switch (mode) {
      case DegradationMode.NORMAL:
        return 0;
      case DegradationMode.USE_FALLBACK_CAPTIONS:
      case DegradationMode.SKIP_CORRUPTED_CONTENT:
        return 1;
      case DegradationMode.SKIP_INGESTION:
      case DegradationMode.QUEUE_FOR_RETRY:
      case DegradationMode.DISABLE_NON_CRITICAL_FEATURES:
        return 2;
      case DegradationMode.CLEANUP_OLD_FILES:
      case DegradationMode.REDUCE_CONCURRENCY:
        return 3;
      case DegradationMode.READ_ONLY_MODE:
        return 4;
      case DegradationMode.EMERGENCY_MODE:
        return 5;
      default:
        return 1;
    }
  }

  /**
   * Send degradation notification
   */
  private async sendDegradationNotification(): Promise<void> {
    if (!this.notificationService || !this.currentState) {
      return;
    }

    const title = `System Degradation: ${this.currentState.mode}`;
    const message = [
      `System has entered degradation mode: ${this.currentState.mode}`,
      `Reason: ${this.currentState.reason}`,
      `Affected components: ${this.currentState.affectedComponents.join(', ') || 'None specified'}`,
      `Auto-recovery: ${this.currentState.autoRecovery ? 'Enabled' : 'Disabled'}`,
      `Recovery actions: ${this.currentState.recoveryActions.join(', ')}`
    ].join('\n');

    try {
      await this.notificationService.sendCriticalAlert(title, message, {
        degradationState: this.currentState,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      logger.error('Failed to send degradation notification', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Get degradation statistics
   */
  getDegradationStats(): {
    currentMode: DegradationMode;
    isInDegradation: boolean;
    activatedAt?: Date;
    durationMs?: number;
    autoRecoveryEnabled: boolean;
  } {
    const result: {
      currentMode: DegradationMode;
      isInDegradation: boolean;
      activatedAt?: Date;
      durationMs?: number;
      autoRecoveryEnabled: boolean;
    } = {
      currentMode: this.currentState?.mode || DegradationMode.NORMAL,
      isInDegradation: this.isInDegradationMode(),
      autoRecoveryEnabled: this.config.autoRecoveryEnabled
    };

    if (this.currentState?.activatedAt) {
      result.activatedAt = this.currentState.activatedAt;
      result.durationMs = Date.now() - this.currentState.activatedAt.getTime();
    }

    return result;
  }
}

// Export singleton instance
export const degradationService = new DegradationService();