import { logger } from '../utils/logger';
import { NotificationService } from './notification-service';
import { AppError, ExternalApiError, ValidationError, NotFoundError } from '../types';

export enum ErrorCategory {
  API_FAILURE = 'api_failure',
  DATA_INTEGRITY = 'data_integrity',
  RESOURCE_CONSTRAINT = 'resource_constraint',
  AUTHENTICATION = 'authentication',
  VALIDATION = 'validation',
  SYSTEM = 'system',
  NETWORK = 'network',
  STORAGE = 'storage',
  MEMORY = 'memory',
  QUEUE = 'queue',
  DATABASE = 'database',
  EXTERNAL_SERVICE = 'external_service',
  UNKNOWN = 'unknown'
}

export enum ErrorSeverity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical'
}

export interface ErrorContext {
  userId?: string;
  requestId?: string;
  operation?: string;
  component?: string;
  metadata?: Record<string, unknown>;
}

export interface ErrorDetails {
  id: string;
  timestamp: Date;
  category: ErrorCategory;
  severity: ErrorSeverity;
  message: string;
  stack?: string;
  context: ErrorContext;
  originalError?: Error;
  retryable: boolean;
  notificationSent: boolean;
  // Enhanced logging details
  processId: number;
  memoryUsage: number;
  requestDuration?: number;
  userAgent?: string;
  ipAddress?: string;
  correlationId?: string;
}

export interface ErrorHandlingResult {
  handled: boolean;
  shouldRetry: boolean;
  shouldNotify: boolean;
  degradationMode?: string;
}

export class ErrorHandler {
  private static instance: ErrorHandler;
  private notificationService?: NotificationService;
  private errorHistory: ErrorDetails[] = [];
  private readonly maxHistorySize = 1000;

  private constructor() {}

  static getInstance(): ErrorHandler {
    if (!ErrorHandler.instance) {
      ErrorHandler.instance = new ErrorHandler();
    }
    return ErrorHandler.instance;
  }

  /**
   * Set the notification service for sending alerts
   */
  setNotificationService(notificationService: NotificationService): void {
    this.notificationService = notificationService;
  }

  /**
   * Handle an error with comprehensive logging and categorization
   */
  async handleError(
    error: Error | AppError,
    context: ErrorContext = {}
  ): Promise<ErrorHandlingResult> {
    const errorDetails = this.categorizeError(error, context);
    
    // Log the error with detailed information
    this.logError(errorDetails);
    
    // Store in error history
    this.addToHistory(errorDetails);
    
    // Determine handling strategy
    const degradationMode = this.getDegradationMode(errorDetails);
    const result: ErrorHandlingResult = {
      handled: true,
      shouldRetry: errorDetails.retryable,
      shouldNotify: this.shouldNotifyAdministrators(errorDetails),
      ...(degradationMode && { degradationMode })
    };

    // Send notifications for critical errors
    if (result.shouldNotify && this.notificationService) {
      try {
        await this.sendErrorNotification(errorDetails);
        errorDetails.notificationSent = true;
      } catch (notificationError) {
        logger.error('Failed to send error notification', {
          originalError: errorDetails.id,
          notificationError: notificationError instanceof Error ? notificationError.message : String(notificationError)
        });
      }
    }

    return result;
  }

  /**
   * Categorize error and determine severity
   */
  private categorizeError(error: Error | AppError, context: ErrorContext): ErrorDetails {
    const errorId = this.generateErrorId();
    const timestamp = new Date();
    
    let category: ErrorCategory;
    let severity: ErrorSeverity;
    let retryable = false;

    // Enhanced categorization based on error type and message
    if (error instanceof ExternalApiError) {
      category = ErrorCategory.API_FAILURE;
      severity = this.getApiErrorSeverity(error);
      retryable = this.isApiErrorRetryable(error);
    } else if (error instanceof ValidationError) {
      category = ErrorCategory.VALIDATION;
      severity = ErrorSeverity.LOW;
      retryable = false;
    } else if (error instanceof NotFoundError) {
      category = ErrorCategory.DATA_INTEGRITY;
      severity = ErrorSeverity.MEDIUM;
      retryable = false;
    } else if (this.isResourceConstraintError(error)) {
      category = ErrorCategory.RESOURCE_CONSTRAINT;
      severity = ErrorSeverity.HIGH;
      retryable = true;
    } else if (this.isAuthenticationError(error)) {
      category = ErrorCategory.AUTHENTICATION;
      severity = ErrorSeverity.CRITICAL;
      retryable = false;
    } else if (this.isDataIntegrityError(error)) {
      category = ErrorCategory.DATA_INTEGRITY;
      severity = ErrorSeverity.HIGH;
      retryable = false;
    } else if (this.isSystemError(error)) {
      category = ErrorCategory.SYSTEM;
      severity = ErrorSeverity.CRITICAL;
      retryable = false;
    } else if (this.isNetworkError(error)) {
      category = ErrorCategory.NETWORK;
      severity = ErrorSeverity.HIGH;
      retryable = true;
    } else if (this.isStorageError(error)) {
      category = ErrorCategory.STORAGE;
      severity = ErrorSeverity.HIGH;
      retryable = true;
    } else if (this.isMemoryError(error)) {
      category = ErrorCategory.MEMORY;
      severity = ErrorSeverity.CRITICAL;
      retryable = false;
    } else if (this.isDatabaseError(error)) {
      category = ErrorCategory.DATABASE;
      severity = ErrorSeverity.CRITICAL;
      retryable = true;
    } else if (this.isQueueError(error)) {
      category = ErrorCategory.QUEUE;
      severity = ErrorSeverity.HIGH;
      retryable = true;
    } else {
      category = ErrorCategory.UNKNOWN;
      severity = ErrorSeverity.MEDIUM;
      retryable = true;
    }

    // Get enhanced system information
    const memUsage = process.memoryUsage();
    
    const errorDetails: ErrorDetails = {
      id: errorId,
      timestamp,
      category,
      severity,
      message: error.message,
      context,
      retryable,
      notificationSent: false,
      // Enhanced logging details
      processId: process.pid,
      memoryUsage: memUsage.heapUsed,
      correlationId: context.requestId || this.generateCorrelationId(),
      ...(error.stack && { stack: error.stack }),
      ...(error && { originalError: error })
    };

    // Add optional fields conditionally
    if (context.metadata?.userAgent) {
      errorDetails.userAgent = context.metadata.userAgent as string;
    }
    if (context.metadata?.ip) {
      errorDetails.ipAddress = context.metadata.ip as string;
    }
    if (context.metadata?.requestDuration) {
      errorDetails.requestDuration = context.metadata.requestDuration as number;
    }

    return errorDetails;
  }

  /**
   * Log error with appropriate level based on severity
   */
  private logError(errorDetails: ErrorDetails): void {
    const logData = {
      errorId: errorDetails.id,
      correlationId: errorDetails.correlationId,
      category: errorDetails.category,
      severity: errorDetails.severity,
      context: errorDetails.context,
      retryable: errorDetails.retryable,
      processId: errorDetails.processId,
      memoryUsage: `${Math.round(errorDetails.memoryUsage / 1024 / 1024)}MB`,
      timestamp: errorDetails.timestamp.toISOString(),
      ...(errorDetails.requestDuration && { requestDurationMs: errorDetails.requestDuration }),
      ...(errorDetails.userAgent && { userAgent: errorDetails.userAgent }),
      ...(errorDetails.ipAddress && { ipAddress: errorDetails.ipAddress }),
      ...(errorDetails.stack && { stack: errorDetails.stack })
    };

    switch (errorDetails.severity) {
      case ErrorSeverity.CRITICAL:
        logger.error(`🚨 CRITICAL ERROR: ${errorDetails.message}`, logData);
        break;
      case ErrorSeverity.HIGH:
        logger.error(`🔴 HIGH SEVERITY ERROR: ${errorDetails.message}`, logData);
        break;
      case ErrorSeverity.MEDIUM:
        logger.warn(`🟡 MEDIUM SEVERITY ERROR: ${errorDetails.message}`, logData);
        break;
      case ErrorSeverity.LOW:
        logger.info(`🟢 LOW SEVERITY ERROR: ${errorDetails.message}`, logData);
        break;
    }
  }

  /**
   * Determine if administrators should be notified
   */
  private shouldNotifyAdministrators(errorDetails: ErrorDetails): boolean {
    // Always notify for critical errors
    if (errorDetails.severity === ErrorSeverity.CRITICAL) {
      return true;
    }

    // Notify for high severity errors in production
    if (errorDetails.severity === ErrorSeverity.HIGH && process.env.NODE_ENV === 'production') {
      return true;
    }

    // Notify for repeated errors of the same type
    const recentSimilarErrors = this.getRecentSimilarErrors(errorDetails, 60 * 60 * 1000); // 1 hour
    if (recentSimilarErrors.length >= 5) {
      return true;
    }

    // Notify for system-wide issues
    if (errorDetails.category === ErrorCategory.SYSTEM || 
        errorDetails.category === ErrorCategory.AUTHENTICATION) {
      return true;
    }

    return false;
  }

  /**
   * Get degradation mode based on error category
   */
  private getDegradationMode(errorDetails: ErrorDetails): string | undefined {
    switch (errorDetails.category) {
      case ErrorCategory.API_FAILURE:
        if (errorDetails.context.component === 'dribbble') {
          return 'skip_ingestion';
        } else if (errorDetails.context.component === 'instagram') {
          return 'queue_for_retry';
        } else if (errorDetails.context.component === 'ai_service') {
          return 'use_fallback_captions';
        }
        break;
      
      case ErrorCategory.RESOURCE_CONSTRAINT:
        if (this.isStorageError(errorDetails.originalError)) {
          return 'cleanup_old_files';
        } else if (this.isMemoryError(errorDetails.originalError)) {
          return 'reduce_concurrency';
        }
        break;
      
      case ErrorCategory.DATA_INTEGRITY:
        return 'skip_corrupted_content';
      
      default:
        return undefined;
    }
    
    return undefined;
  }

  /**
   * Send error notification to administrators
   */
  private async sendErrorNotification(errorDetails: ErrorDetails): Promise<void> {
    if (!this.notificationService) {
      return;
    }

    const title = `System Error - ${errorDetails.severity.toUpperCase()}`;
    const message = this.formatErrorNotificationMessage(errorDetails);
    
    await this.notificationService.sendCriticalAlert(title, message, {
      errorId: errorDetails.id,
      category: errorDetails.category,
      severity: errorDetails.severity,
      timestamp: errorDetails.timestamp.toISOString(),
      context: errorDetails.context
    });
  }

  /**
   * Format error notification message
   */
  private formatErrorNotificationMessage(errorDetails: ErrorDetails): string {
    const lines = [
      `🚨 System Error Alert`,
      ``,
      `Error ID: ${errorDetails.id}`,
      `Correlation ID: ${errorDetails.correlationId}`,
      `Category: ${errorDetails.category.toUpperCase()}`,
      `Severity: ${errorDetails.severity.toUpperCase()}`,
      `Message: ${errorDetails.message}`,
      `Timestamp: ${errorDetails.timestamp.toISOString()}`,
      `Process ID: ${errorDetails.processId}`,
      `Memory Usage: ${Math.round(errorDetails.memoryUsage / 1024 / 1024)}MB`,
    ];

    if (errorDetails.context.component) {
      lines.push(`Component: ${errorDetails.context.component}`);
    }

    if (errorDetails.context.operation) {
      lines.push(`Operation: ${errorDetails.context.operation}`);
    }

    if (errorDetails.context.userId) {
      lines.push(`User ID: ${errorDetails.context.userId}`);
    }

    if (errorDetails.ipAddress) {
      lines.push(`IP Address: ${errorDetails.ipAddress}`);
    }

    if (errorDetails.requestDuration) {
      lines.push(`Request Duration: ${errorDetails.requestDuration}ms`);
    }

    lines.push('');
    if (errorDetails.retryable) {
      lines.push('✅ Status: Retryable - System will attempt automatic recovery');
    } else {
      lines.push('❌ Status: Non-retryable - Manual intervention may be required');
    }

    // Add context metadata if available
    if (errorDetails.context.metadata && Object.keys(errorDetails.context.metadata).length > 0) {
      lines.push('');
      lines.push('Additional Context:');
      Object.entries(errorDetails.context.metadata).forEach(([key, value]) => {
        if (key !== 'userAgent' && key !== 'ip' && key !== 'requestDuration') {
          lines.push(`  ${key}: ${JSON.stringify(value)}`);
        }
      });
    }

    return lines.join('\n');
  }

  /**
   * Add error to history and maintain size limit
   */
  private addToHistory(errorDetails: ErrorDetails): void {
    this.errorHistory.unshift(errorDetails);
    
    if (this.errorHistory.length > this.maxHistorySize) {
      this.errorHistory = this.errorHistory.slice(0, this.maxHistorySize);
    }
  }

  /**
   * Get recent similar errors
   */
  private getRecentSimilarErrors(errorDetails: ErrorDetails, timeWindowMs: number): ErrorDetails[] {
    const cutoffTime = new Date(Date.now() - timeWindowMs);
    
    return this.errorHistory.filter(error => 
      error.timestamp > cutoffTime &&
      error.category === errorDetails.category &&
      error.message === errorDetails.message
    );
  }

  /**
   * Generate unique error ID
   */
  private generateErrorId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 8);
    return `err_${timestamp}_${random}`;
  }

  /**
   * Determine API error severity
   */
  private getApiErrorSeverity(error: ExternalApiError): ErrorSeverity {
    const message = error.message.toLowerCase();
    
    if (message.includes('rate limit') || message.includes('429')) {
      return ErrorSeverity.MEDIUM;
    } else if (message.includes('unauthorized') || message.includes('401')) {
      return ErrorSeverity.CRITICAL;
    } else if (message.includes('forbidden') || message.includes('403')) {
      return ErrorSeverity.HIGH;
    } else if (message.includes('not found') || message.includes('404')) {
      return ErrorSeverity.LOW;
    } else if (message.includes('500') || message.includes('502') || message.includes('503')) {
      return ErrorSeverity.HIGH;
    }
    
    return ErrorSeverity.MEDIUM;
  }

  /**
   * Determine if API error is retryable
   */
  private isApiErrorRetryable(error: ExternalApiError): boolean {
    const message = error.message.toLowerCase();
    
    // Non-retryable errors
    if (message.includes('unauthorized') || message.includes('401') ||
        message.includes('forbidden') || message.includes('403') ||
        message.includes('not found') || message.includes('404') ||
        message.includes('bad request') || message.includes('400')) {
      return false;
    }
    
    // Retryable errors
    return true;
  }

  /**
   * Check if error is related to resource constraints
   */
  private isResourceConstraintError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('enospc') || // No space left
           message.includes('emfile') || // Too many open files
           message.includes('enomem') || // Out of memory
           message.includes('storage') ||
           message.includes('disk space') ||
           message.includes('memory');
  }

  /**
   * Check if error is authentication related
   */
  private isAuthenticationError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('unauthorized') ||
           message.includes('authentication') ||
           message.includes('invalid token') ||
           message.includes('expired token') ||
           message.includes('access denied');
  }

  /**
   * Check if error is data integrity related
   */
  private isDataIntegrityError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('constraint') ||
           message.includes('foreign key') ||
           message.includes('unique') ||
           message.includes('corrupted') ||
           message.includes('invalid data') ||
           message.includes('malformed');
  }

  /**
   * Check if error is system related
   */
  private isSystemError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('econnrefused') ||
           message.includes('timeout') ||
           message.includes('network') ||
           message.includes('connection') ||
           message.includes('system');
  }

  /**
   * Check if error is storage related
   */
  private isStorageError(error?: Error): boolean {
    if (!error) return false;
    const message = error.message.toLowerCase();
    return message.includes('enospc') ||
           message.includes('storage') ||
           message.includes('disk space');
  }

  /**
   * Check if error is memory related
   */
  private isMemoryError(error?: Error): boolean {
    if (!error) return false;
    const message = error.message.toLowerCase();
    return message.includes('enomem') ||
           message.includes('memory') ||
           message.includes('heap');
  }

  /**
   * Check if error is network related
   */
  private isNetworkError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('econnrefused') ||
           message.includes('enotfound') ||
           message.includes('etimedout') ||
           message.includes('econnreset') ||
           message.includes('network') ||
           message.includes('dns') ||
           message.includes('connection refused') ||
           message.includes('connection timeout');
  }

  /**
   * Check if error is database related
   */
  private isDatabaseError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('connection terminated') ||
           message.includes('database') ||
           message.includes('postgresql') ||
           message.includes('pg_') ||
           message.includes('relation') ||
           message.includes('column') ||
           message.includes('syntax error') ||
           message.includes('duplicate key') ||
           message.includes('violates');
  }

  /**
   * Check if error is queue related
   */
  private isQueueError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return message.includes('queue') ||
           message.includes('job') ||
           message.includes('worker') ||
           message.includes('redis') ||
           message.includes('bull');
  }

  /**
   * Generate correlation ID for error tracking
   */
  private generateCorrelationId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 8);
    return `corr_${timestamp}_${random}`;
  }

  /**
   * Get error statistics
   */
  getErrorStats(timeWindowMs: number = 24 * 60 * 60 * 1000): {
    total: number;
    byCategory: Record<ErrorCategory, number>;
    bySeverity: Record<ErrorSeverity, number>;
    retryableCount: number;
    notificationsSent: number;
  } {
    const cutoffTime = new Date(Date.now() - timeWindowMs);
    const recentErrors = this.errorHistory.filter(error => error.timestamp > cutoffTime);

    const byCategory = Object.values(ErrorCategory).reduce((acc, category) => {
      acc[category] = recentErrors.filter(error => error.category === category).length;
      return acc;
    }, {} as Record<ErrorCategory, number>);

    const bySeverity = Object.values(ErrorSeverity).reduce((acc, severity) => {
      acc[severity] = recentErrors.filter(error => error.severity === severity).length;
      return acc;
    }, {} as Record<ErrorSeverity, number>);

    return {
      total: recentErrors.length,
      byCategory,
      bySeverity,
      retryableCount: recentErrors.filter(error => error.retryable).length,
      notificationsSent: recentErrors.filter(error => error.notificationSent).length
    };
  }

  /**
   * Get recent errors
   */
  getRecentErrors(limit: number = 50): ErrorDetails[] {
    return this.errorHistory.slice(0, limit);
  }

  /**
   * Clear error history
   */
  clearHistory(): void {
    this.errorHistory = [];
  }
}

// Export singleton instance
export const errorHandler = ErrorHandler.getInstance();