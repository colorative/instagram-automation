import { errorHandler, ErrorCategory, ErrorSeverity, ErrorDetails } from './error-handler';
import { degradationService, DegradationMode } from './degradation-service';
import { systemMonitor } from './system-monitor';
import { NotificationService } from './notification-service';
import { logger } from '../utils/logger';

export interface ErrorReport {
  id: string;
  generatedAt: Date;
  timeRange: {
    start: Date;
    end: Date;
  };
  summary: {
    totalErrors: number;
    criticalErrors: number;
    errorsByCategory: Record<ErrorCategory, number>;
    errorsBySeverity: Record<ErrorSeverity, number>;
    topErrorMessages: Array<{ message: string; count: number }>;
    affectedComponents: string[];
  };
  trends: {
    errorRateChange: number; // percentage change from previous period
    newErrorTypes: string[];
    resolvedErrorTypes: string[];
  };
  systemImpact: {
    degradationTriggered: boolean;
    currentDegradationMode: DegradationMode;
    systemHealthScore: number; // 0-100
    affectedOperations: string[];
  };
  recommendations: string[];
}

export interface ErrorAnalytics {
  errorFrequency: Record<string, number>;
  errorPatterns: Array<{
    pattern: string;
    frequency: number;
    severity: ErrorSeverity;
    suggestedAction: string;
  }>;
  componentReliability: Record<string, {
    errorCount: number;
    reliabilityScore: number; // 0-100
    lastError?: Date;
  }>;
  recoveryMetrics: {
    averageRecoveryTime: number; // in minutes
    successfulRecoveries: number;
    failedRecoveries: number;
  };
}

export class ErrorReportingService {
  private notificationService?: NotificationService;
  private reportHistory: ErrorReport[] = [];
  private readonly maxReportHistory = 100;

  constructor() {}

  /**
   * Set notification service for sending reports
   */
  setNotificationService(notificationService: NotificationService): void {
    this.notificationService = notificationService;
  }

  /**
   * Generate comprehensive error report for a time period
   */
  async generateErrorReport(
    startTime: Date,
    endTime: Date = new Date()
  ): Promise<ErrorReport> {
    const reportId = this.generateReportId();
    
    try {
      // Get error statistics for the time period
      const timeRangeMs = endTime.getTime() - startTime.getTime();
      const errorStats = errorHandler.getErrorStats(timeRangeMs);
      const recentErrors = errorHandler.getRecentErrors(1000)
        .filter(error => error.timestamp >= startTime && error.timestamp <= endTime);

      // Analyze error patterns
      const topErrorMessages = this.getTopErrorMessages(recentErrors);
      const affectedComponents = this.getAffectedComponents(recentErrors);
      
      // Get system impact information
      const degradationState = degradationService.getCurrentState();
      const systemHealth = await systemMonitor.getLastHealthCheck();
      const systemHealthScore = this.calculateSystemHealthScore(systemHealth);

      // Calculate trends (compare with previous period)
      const trends = await this.calculateErrorTrends(startTime, endTime, recentErrors);

      // Generate recommendations
      const recommendations = this.generateRecommendations(recentErrors, degradationState);

      const report: ErrorReport = {
        id: reportId,
        generatedAt: new Date(),
        timeRange: { start: startTime, end: endTime },
        summary: {
          totalErrors: errorStats.total,
          criticalErrors: errorStats.bySeverity.critical || 0,
          errorsByCategory: errorStats.byCategory,
          errorsBySeverity: errorStats.bySeverity,
          topErrorMessages,
          affectedComponents
        },
        trends,
        systemImpact: {
          degradationTriggered: degradationService.isInDegradationMode(),
          currentDegradationMode: degradationState?.mode || DegradationMode.NORMAL,
          systemHealthScore,
          affectedOperations: degradationState?.affectedComponents || []
        },
        recommendations
      };

      // Store report in history
      this.addReportToHistory(report);

      logger.info('Error report generated', {
        reportId,
        timeRange: `${startTime.toISOString()} - ${endTime.toISOString()}`,
        totalErrors: report.summary.totalErrors,
        criticalErrors: report.summary.criticalErrors
      });

      return report;

    } catch (error) {
      logger.error('Failed to generate error report', {
        error: error instanceof Error ? error.message : String(error),
        reportId,
        timeRange: `${startTime.toISOString()} - ${endTime.toISOString()}`
      });
      throw error;
    }
  }

  /**
   * Generate error analytics for deeper insights
   */
  async generateErrorAnalytics(timeRangeMs: number = 24 * 60 * 60 * 1000): Promise<ErrorAnalytics> {
    const recentErrors = errorHandler.getRecentErrors(1000)
      .filter(error => Date.now() - error.timestamp.getTime() <= timeRangeMs);

    const errorFrequency = this.calculateErrorFrequency(recentErrors);
    const errorPatterns = this.identifyErrorPatterns(recentErrors);
    const componentReliability = this.calculateComponentReliability(recentErrors);
    const recoveryMetrics = this.calculateRecoveryMetrics();

    return {
      errorFrequency,
      errorPatterns,
      componentReliability,
      recoveryMetrics
    };
  }

  /**
   * Send daily error report to administrators
   */
  async sendDailyErrorReport(): Promise<void> {
    const endTime = new Date();
    const startTime = new Date(endTime.getTime() - 24 * 60 * 60 * 1000); // 24 hours ago

    try {
      const report = await this.generateErrorReport(startTime, endTime);
      
      if (this.notificationService && this.shouldSendReport(report)) {
        const title = `Daily Error Report - ${report.summary.totalErrors} errors`;
        const message = this.formatReportForNotification(report);
        
        await this.notificationService.sendCriticalAlert(title, message, {
          reportId: report.id,
          errorCount: report.summary.totalErrors,
          criticalErrors: report.summary.criticalErrors,
          systemHealthScore: report.systemImpact.systemHealthScore
        });

        logger.info('Daily error report sent', { reportId: report.id });
      }

    } catch (error) {
      logger.error('Failed to send daily error report', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Get error report by ID
   */
  getErrorReport(reportId: string): ErrorReport | undefined {
    return this.reportHistory.find(report => report.id === reportId);
  }

  /**
   * Get recent error reports
   */
  getRecentReports(limit: number = 10): ErrorReport[] {
    return this.reportHistory.slice(0, limit);
  }

  /**
   * Calculate top error messages
   */
  private getTopErrorMessages(errors: ErrorDetails[]): Array<{ message: string; count: number }> {
    const messageCounts = new Map<string, number>();
    
    errors.forEach(error => {
      const message = error.message.substring(0, 100); // Truncate for grouping
      messageCounts.set(message, (messageCounts.get(message) || 0) + 1);
    });

    return Array.from(messageCounts.entries())
      .map(([message, count]) => ({ message, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }

  /**
   * Get affected components
   */
  private getAffectedComponents(errors: ErrorDetails[]): string[] {
    const components = new Set<string>();
    
    errors.forEach(error => {
      if (error.context.component) {
        components.add(error.context.component);
      }
    });

    return Array.from(components);
  }

  /**
   * Calculate system health score
   */
  private calculateSystemHealthScore(systemHealth: any): number {
    if (!systemHealth) return 0;

    switch (systemHealth.overall) {
      case 'healthy':
        return 100;
      case 'degraded':
        return 60;
      case 'unhealthy':
        return 20;
      default:
        return 0;
    }
  }

  /**
   * Calculate error trends
   */
  private async calculateErrorTrends(
    startTime: Date,
    endTime: Date,
    currentErrors: ErrorDetails[]
  ): Promise<ErrorReport['trends']> {
    // Get previous period for comparison
    const periodDuration = endTime.getTime() - startTime.getTime();
    const previousStartTime = new Date(startTime.getTime() - periodDuration);
    const previousEndTime = startTime;

    const previousErrors = errorHandler.getRecentErrors(1000)
      .filter(error => error.timestamp >= previousStartTime && error.timestamp < previousEndTime);

    const currentErrorRate = currentErrors.length;
    const previousErrorRate = previousErrors.length;
    
    const errorRateChange = previousErrorRate === 0 
      ? (currentErrorRate > 0 ? 100 : 0)
      : ((currentErrorRate - previousErrorRate) / previousErrorRate) * 100;

    // Identify new and resolved error types
    const currentErrorTypes = new Set(currentErrors.map(e => e.message));
    const previousErrorTypes = new Set(previousErrors.map(e => e.message));

    const newErrorTypes = Array.from(currentErrorTypes).filter(type => !previousErrorTypes.has(type));
    const resolvedErrorTypes = Array.from(previousErrorTypes).filter(type => !currentErrorTypes.has(type));

    return {
      errorRateChange: Math.round(errorRateChange * 100) / 100,
      newErrorTypes: newErrorTypes.slice(0, 5), // Limit to top 5
      resolvedErrorTypes: resolvedErrorTypes.slice(0, 5)
    };
  }

  /**
   * Generate recommendations based on error patterns
   */
  private generateRecommendations(
    errors: ErrorDetails[],
    degradationState: any
  ): string[] {
    const recommendations: string[] = [];

    // Check for high error rates
    if (errors.length > 50) {
      recommendations.push('High error rate detected - consider investigating system stability');
    }

    // Check for critical errors
    const criticalErrors = errors.filter(e => e.severity === ErrorSeverity.CRITICAL);
    if (criticalErrors.length > 0) {
      recommendations.push(`${criticalErrors.length} critical errors require immediate attention`);
    }

    // Check for repeated errors
    const errorCounts = new Map<string, number>();
    errors.forEach(error => {
      errorCounts.set(error.message, (errorCounts.get(error.message) || 0) + 1);
    });

    const repeatedErrors = Array.from(errorCounts.entries()).filter(([, count]) => count >= 5);
    if (repeatedErrors.length > 0) {
      recommendations.push('Repeated error patterns detected - consider implementing permanent fixes');
    }

    // Check degradation state
    if (degradationState && degradationState.mode !== DegradationMode.NORMAL) {
      recommendations.push(`System in degradation mode (${degradationState.mode}) - follow recovery actions`);
    }

    // Component-specific recommendations
    const componentErrors = new Map<string, number>();
    errors.forEach(error => {
      if (error.context.component) {
        componentErrors.set(error.context.component, (componentErrors.get(error.context.component) || 0) + 1);
      }
    });

    componentErrors.forEach((count, component) => {
      if (count > 10) {
        recommendations.push(`High error rate in ${component} component - investigate service health`);
      }
    });

    return recommendations.length > 0 ? recommendations : ['No specific recommendations at this time'];
  }

  /**
   * Calculate error frequency
   */
  private calculateErrorFrequency(errors: ErrorDetails[]): Record<string, number> {
    const frequency: Record<string, number> = {};
    
    errors.forEach(error => {
      const key = `${error.category}:${error.severity}`;
      frequency[key] = (frequency[key] || 0) + 1;
    });

    return frequency;
  }

  /**
   * Identify error patterns
   */
  private identifyErrorPatterns(errors: ErrorDetails[]): ErrorAnalytics['errorPatterns'] {
    const patterns = new Map<string, { count: number; severity: ErrorSeverity; errors: ErrorDetails[] }>();

    errors.forEach(error => {
      // Group by error message pattern (first 50 characters)
      const pattern = error.message.substring(0, 50);
      
      if (!patterns.has(pattern)) {
        patterns.set(pattern, { count: 0, severity: error.severity, errors: [] });
      }
      
      const patternData = patterns.get(pattern)!;
      patternData.count++;
      patternData.errors.push(error);
      
      // Use highest severity
      if (this.getSeverityWeight(error.severity) > this.getSeverityWeight(patternData.severity)) {
        patternData.severity = error.severity;
      }
    });

    return Array.from(patterns.entries())
      .filter(([, data]) => data.count >= 2) // Only patterns that occur multiple times
      .map(([pattern, data]) => ({
        pattern,
        frequency: data.count,
        severity: data.severity,
        suggestedAction: this.getSuggestedAction(pattern, data.severity, data.errors)
      }))
      .sort((a, b) => b.frequency - a.frequency)
      .slice(0, 10);
  }

  /**
   * Calculate component reliability
   */
  private calculateComponentReliability(errors: ErrorDetails[]): ErrorAnalytics['componentReliability'] {
    const componentStats = new Map<string, { errorCount: number; lastError?: Date }>();

    errors.forEach(error => {
      const component = error.context.component || 'unknown';
      
      if (!componentStats.has(component)) {
        componentStats.set(component, { errorCount: 0 });
      }
      
      const stats = componentStats.get(component)!;
      stats.errorCount++;
      
      if (!stats.lastError || error.timestamp > stats.lastError) {
        stats.lastError = error.timestamp;
      }
    });

    const result: ErrorAnalytics['componentReliability'] = {};
    
    componentStats.forEach((stats, component) => {
      // Calculate reliability score (100 - error rate penalty)
      const reliabilityScore = Math.max(0, 100 - (stats.errorCount * 2));
      
      result[component] = {
        errorCount: stats.errorCount,
        reliabilityScore,
        ...(stats.lastError && { lastError: stats.lastError })
      };
    });

    return result;
  }

  /**
   * Calculate recovery metrics
   */
  private calculateRecoveryMetrics(): ErrorAnalytics['recoveryMetrics'] {
    const degradationStats = degradationService.getDegradationStats();
    
    // This is a simplified implementation
    // In a real system, you'd track actual recovery events
    return {
      averageRecoveryTime: 15, // minutes
      successfulRecoveries: 0,
      failedRecoveries: 0
    };
  }

  /**
   * Get severity weight for comparison
   */
  private getSeverityWeight(severity: ErrorSeverity): number {
    switch (severity) {
      case ErrorSeverity.CRITICAL: return 4;
      case ErrorSeverity.HIGH: return 3;
      case ErrorSeverity.MEDIUM: return 2;
      case ErrorSeverity.LOW: return 1;
      default: return 0;
    }
  }

  /**
   * Get suggested action for error pattern
   */
  private getSuggestedAction(pattern: string, severity: ErrorSeverity, errors: ErrorDetails[]): string {
    const lowerPattern = pattern.toLowerCase();
    
    if (lowerPattern.includes('timeout') || lowerPattern.includes('connection')) {
      return 'Check network connectivity and increase timeout values';
    } else if (lowerPattern.includes('rate limit') || lowerPattern.includes('429')) {
      return 'Implement exponential backoff and reduce request frequency';
    } else if (lowerPattern.includes('unauthorized') || lowerPattern.includes('401')) {
      return 'Verify API credentials and refresh tokens';
    } else if (lowerPattern.includes('memory') || lowerPattern.includes('heap')) {
      return 'Investigate memory leaks and optimize memory usage';
    } else if (lowerPattern.includes('storage') || lowerPattern.includes('disk')) {
      return 'Clean up old files and monitor storage usage';
    } else if (severity === ErrorSeverity.CRITICAL) {
      return 'Immediate investigation required - critical system impact';
    } else {
      return 'Monitor pattern and investigate if frequency increases';
    }
  }

  /**
   * Check if report should be sent
   */
  private shouldSendReport(report: ErrorReport): boolean {
    // Send if there are critical errors
    if (report.summary.criticalErrors > 0) {
      return true;
    }

    // Send if error rate is high
    if (report.summary.totalErrors > 20) {
      return true;
    }

    // Send if system is in degradation mode
    if (report.systemImpact.degradationTriggered) {
      return true;
    }

    // Send if system health is poor
    if (report.systemImpact.systemHealthScore < 70) {
      return true;
    }

    return false;
  }

  /**
   * Format report for notification
   */
  private formatReportForNotification(report: ErrorReport): string {
    const lines = [
      `📊 Daily Error Report - ${report.timeRange.start.toDateString()}`,
      '',
      `📈 Summary:`,
      `  • Total Errors: ${report.summary.totalErrors}`,
      `  • Critical Errors: ${report.summary.criticalErrors}`,
      `  • System Health Score: ${report.systemImpact.systemHealthScore}/100`,
      ''
    ];

    if (report.systemImpact.degradationTriggered) {
      lines.push(`⚠️ System Status: Degraded (${report.systemImpact.currentDegradationMode})`);
      lines.push('');
    }

    if (report.summary.topErrorMessages.length > 0) {
      lines.push('🔍 Top Error Messages:');
      report.summary.topErrorMessages.slice(0, 3).forEach(({ message, count }) => {
        lines.push(`  • ${message.substring(0, 60)}... (${count}x)`);
      });
      lines.push('');
    }

    if (report.trends.errorRateChange !== 0) {
      const trend = report.trends.errorRateChange > 0 ? '📈' : '📉';
      lines.push(`${trend} Error Rate Change: ${report.trends.errorRateChange.toFixed(1)}%`);
      lines.push('');
    }

    if (report.recommendations.length > 0) {
      lines.push('💡 Recommendations:');
      report.recommendations.slice(0, 3).forEach(rec => {
        lines.push(`  • ${rec}`);
      });
    }

    return lines.join('\n');
  }

  /**
   * Add report to history
   */
  private addReportToHistory(report: ErrorReport): void {
    this.reportHistory.unshift(report);
    
    if (this.reportHistory.length > this.maxReportHistory) {
      this.reportHistory = this.reportHistory.slice(0, this.maxReportHistory);
    }
  }

  /**
   * Generate unique report ID
   */
  private generateReportId(): string {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 8);
    return `report_${timestamp}_${random}`;
  }
}

// Export singleton instance
export const errorReportingService = new ErrorReportingService();