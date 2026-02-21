import { promises as fs } from 'fs';
import { logger } from '../utils/logger';
import { errorHandler, ErrorCategory, ErrorSeverity } from './error-handler';
import { NotificationService } from './notification-service';
import { config } from '../config';

export interface SystemHealth {
  overall: 'healthy' | 'degraded' | 'unhealthy';
  components: {
    database: ComponentHealth;
    redis: ComponentHealth;
    storage: ComponentHealth;
    memory: ComponentHealth;
    dribbbleApi: ComponentHealth;
    instagramApi: ComponentHealth;
    aiService: ComponentHealth;
  };
  timestamp: Date;
}

export interface ComponentHealth {
  status: 'healthy' | 'degraded' | 'unhealthy';
  message?: string;
  metrics?: Record<string, number | string | Date>;
  lastChecked: Date;
}

export interface SystemMetrics {
  memoryUsage: {
    used: number;
    total: number;
    percentage: number;
    heapUsed: number;
    heapTotal: number;
    external: number;
  };
  storageUsage: {
    used: number;
    available: number;
    percentage: number;
  };
  errorRates: {
    last1Hour: number;
    last24Hours: number;
    criticalErrors: number;
  };
  apiHealth: {
    dribbble: boolean;
    instagram: boolean;
    aiService: boolean;
  };
  performance: {
    cpuUsage: number;
    loadAverage: number[];
    uptime: number;
    eventLoopDelay: number;
  };
  network: {
    activeConnections: number;
    requestsPerMinute: number;
    averageResponseTime: number;
  };
}

export class SystemMonitor {
  private notificationService?: NotificationService;
  private lastHealthCheck?: SystemHealth;
  private monitoringInterval: NodeJS.Timeout | null = null;
  private readonly checkIntervalMs = 60000; // 1 minute
  private performanceMetrics: {
    requestCount: number;
    totalResponseTime: number;
    lastResetTime: number;
  } = {
    requestCount: 0,
    totalResponseTime: 0,
    lastResetTime: Date.now()
  };

  constructor() {}

  /**
   * Set notification service for alerts
   */
  setNotificationService(notificationService: NotificationService): void {
    this.notificationService = notificationService;
  }

  /**
   * Start continuous system monitoring
   */
  startMonitoring(): void {
    if (this.monitoringInterval) {
      return; // Already monitoring
    }

    logger.info('Starting system monitoring');
    
    // Initial health check
    this.performHealthCheck().catch(error => {
      logger.error('Initial health check failed', { error: error.message });
    });

    // Set up periodic monitoring
    this.monitoringInterval = setInterval(async () => {
      try {
        await this.performHealthCheck();
      } catch (error) {
        logger.error('Periodic health check failed', { 
          error: error instanceof Error ? error.message : String(error) 
        });
      }
    }, this.checkIntervalMs);
  }

  /**
   * Stop system monitoring
   */
  stopMonitoring(): void {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = null;
      logger.info('System monitoring stopped');
    }
  }

  /**
   * Perform comprehensive health check
   */
  async performHealthCheck(): Promise<SystemHealth> {
    const timestamp = new Date();
    
    const [
      databaseHealth,
      redisHealth,
      storageHealth,
      memoryHealth,
      dribbbleHealth,
      instagramHealth,
      aiServiceHealth
    ] = await Promise.allSettled([
      this.checkDatabaseHealth(),
      this.checkRedisHealth(),
      this.checkStorageHealth(),
      this.checkMemoryHealth(),
      this.checkDribbbleApiHealth(),
      this.checkInstagramApiHealth(),
      this.checkAiServiceHealth()
    ]);

    const components = {
      database: this.getHealthFromPromise(databaseHealth, 'database'),
      redis: this.getHealthFromPromise(redisHealth, 'redis'),
      storage: this.getHealthFromPromise(storageHealth, 'storage'),
      memory: this.getHealthFromPromise(memoryHealth, 'memory'),
      dribbbleApi: this.getHealthFromPromise(dribbbleHealth, 'dribbble_api'),
      instagramApi: this.getHealthFromPromise(instagramHealth, 'instagram_api'),
      aiService: this.getHealthFromPromise(aiServiceHealth, 'ai_service')
    };

    const overall = this.calculateOverallHealth(components);
    
    const health: SystemHealth = {
      overall,
      components,
      timestamp
    };

    // Check for health changes and send alerts
    await this.handleHealthChanges(health);
    
    this.lastHealthCheck = health;
    return health;
  }

  /**
   * Get current system metrics
   */
  async getSystemMetrics(): Promise<SystemMetrics> {
    const [memoryUsage, storageUsage, performanceMetrics] = await Promise.all([
      this.getMemoryUsage(),
      this.getStorageUsage(),
      this.getPerformanceMetrics()
    ]);

    const errorStats = errorHandler.getErrorStats();
    
    return {
      memoryUsage,
      storageUsage,
      errorRates: {
        last1Hour: errorStats.total,
        last24Hours: errorHandler.getErrorStats(24 * 60 * 60 * 1000).total,
        criticalErrors: errorStats.bySeverity.critical || 0
      },
      apiHealth: {
        dribbble: this.lastHealthCheck?.components.dribbbleApi.status === 'healthy' || false,
        instagram: this.lastHealthCheck?.components.instagramApi.status === 'healthy' || false,
        aiService: this.lastHealthCheck?.components.aiService.status === 'healthy' || false
      },
      performance: performanceMetrics,
      network: this.getNetworkMetrics()
    };
  }

  /**
   * Check database connectivity and performance
   */
  private async checkDatabaseHealth(): Promise<ComponentHealth> {
    try {
      // This would typically use your database connection
      // For now, we'll simulate a basic check
      const startTime = Date.now();
      
      // TODO: Replace with actual database health check
      // Example: await db.query('SELECT 1');
      // Example: await db.query('SELECT COUNT(*) FROM design_shots');
      
      const responseTime = Date.now() - startTime;
      
      if (responseTime > 5000) {
        return {
          status: 'degraded',
          message: 'Database response time is slow',
          metrics: { responseTimeMs: responseTime },
          lastChecked: new Date()
        };
      }

      // Check for connection pool health
      // TODO: Add actual connection pool metrics
      const connectionPoolMetrics = {
        activeConnections: 5, // Mock data
        idleConnections: 10,
        totalConnections: 15,
        maxConnections: 20
      };

      return {
        status: 'healthy',
        metrics: { 
          responseTimeMs: responseTime,
          ...connectionPoolMetrics
        },
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'Database connection failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Check Redis connectivity and performance
   */
  private async checkRedisHealth(): Promise<ComponentHealth> {
    try {
      // This would typically use your Redis connection
      // For now, we'll simulate a basic check
      const startTime = Date.now();
      
      // TODO: Replace with actual Redis health check
      // Example: await redis.ping();
      // Example: const info = await redis.info();
      
      const responseTime = Date.now() - startTime;

      // Mock Redis metrics
      const redisMetrics = {
        responseTimeMs: responseTime,
        connectedClients: 3,
        usedMemory: 1024 * 1024 * 50, // 50MB
        keyspaceHits: 1000,
        keyspaceMisses: 100,
        evictedKeys: 0
      };

      if (responseTime > 1000) {
        return {
          status: 'degraded',
          message: 'Redis response time is slow',
          metrics: redisMetrics,
          lastChecked: new Date()
        };
      }

      return {
        status: 'healthy',
        metrics: redisMetrics,
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'Redis connection failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Check storage space and accessibility
   */
  private async checkStorageHealth(): Promise<ComponentHealth> {
    try {
      const storagePath = config.storage.path;
      const stats = await fs.stat(storagePath);
      
      if (!stats.isDirectory()) {
        throw new Error('Storage path is not a directory');
      }

      // Check available space (this is a simplified check)
      const usage = await this.getStorageUsage();
      
      if (usage.percentage > 90) {
        return {
          status: 'unhealthy',
          message: 'Storage space critically low',
          metrics: { usagePercentage: usage.percentage },
          lastChecked: new Date()
        };
      } else if (usage.percentage > 80) {
        return {
          status: 'degraded',
          message: 'Storage space running low',
          metrics: { usagePercentage: usage.percentage },
          lastChecked: new Date()
        };
      }

      return {
        status: 'healthy',
        metrics: { usagePercentage: usage.percentage },
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'Storage check failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Check memory usage
   */
  private async checkMemoryHealth(): Promise<ComponentHealth> {
    try {
      const usage = await this.getMemoryUsage();
      
      if (usage.percentage > 90) {
        return {
          status: 'unhealthy',
          message: 'Memory usage critically high',
          metrics: { usagePercentage: usage.percentage },
          lastChecked: new Date()
        };
      } else if (usage.percentage > 80) {
        return {
          status: 'degraded',
          message: 'Memory usage high',
          metrics: { usagePercentage: usage.percentage },
          lastChecked: new Date()
        };
      }

      return {
        status: 'healthy',
        metrics: { usagePercentage: usage.percentage },
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'Memory check failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Check Dribbble API health
   */
  private async checkDribbbleApiHealth(): Promise<ComponentHealth> {
    try {
      const startTime = Date.now();
      
      // This would use the actual Dribbble client
      // For now, we'll simulate the check
      
      // TODO: Replace with actual API health check
      // Example: await dribbbleClient.testConnection();
      // Example: const response = await dribbbleClient.getShots({ per_page: 1 });
      
      const responseTime = Date.now() - startTime;

      // Mock API metrics
      const apiMetrics = {
        responseTimeMs: responseTime,
        rateLimitRemaining: 55, // Out of 60 per minute
        rateLimitReset: Date.now() + 60000, // Reset in 1 minute
        lastSuccessfulRequest: new Date(),
        consecutiveFailures: 0
      };

      if (responseTime > 5000) {
        return {
          status: 'degraded',
          message: 'Dribbble API response time is slow',
          metrics: apiMetrics,
          lastChecked: new Date()
        };
      }

      return {
        status: 'healthy',
        metrics: apiMetrics,
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'Dribbble API check failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Check Instagram API health
   */
  private async checkInstagramApiHealth(): Promise<ComponentHealth> {
    try {
      const startTime = Date.now();
      
      // This would use the actual Instagram client
      // For now, we'll simulate the check
      
      // TODO: Replace with actual API health check
      // Example: await instagramClient.testConnection();
      // Example: const account = await instagramClient.getAccountInfo();
      
      const responseTime = Date.now() - startTime;

      // Mock Instagram API metrics
      const apiMetrics = {
        responseTimeMs: responseTime,
        rateLimitRemaining: 180, // Out of 200 per hour
        rateLimitReset: Date.now() + 3600000, // Reset in 1 hour
        postsToday: 3, // Out of 50 daily limit
        lastSuccessfulPost: new Date(Date.now() - 4 * 60 * 60 * 1000), // 4 hours ago
        consecutiveFailures: 0
      };

      if (responseTime > 5000) {
        return {
          status: 'degraded',
          message: 'Instagram API response time is slow',
          metrics: apiMetrics,
          lastChecked: new Date()
        };
      }

      // Check if we're approaching rate limits
      if (apiMetrics.rateLimitRemaining < 20) {
        return {
          status: 'degraded',
          message: 'Instagram API rate limit running low',
          metrics: apiMetrics,
          lastChecked: new Date()
        };
      }

      return {
        status: 'healthy',
        metrics: apiMetrics,
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'Instagram API check failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Check AI service health
   */
  private async checkAiServiceHealth(): Promise<ComponentHealth> {
    try {
      const startTime = Date.now();
      
      // This would use the actual AI service client
      // For now, we'll simulate the check
      
      // TODO: Replace with actual AI service health check
      // Example: await aiService.testConnection();
      // Example: const response = await aiService.generateCaption('test');
      
      const responseTime = Date.now() - startTime;

      // Mock AI service metrics
      const aiMetrics = {
        responseTimeMs: responseTime,
        rateLimitRemaining: 950, // Out of 1000 requests per day
        rateLimitReset: Date.now() + 24 * 60 * 60 * 1000, // Reset in 24 hours
        tokensUsed: 15000, // Out of daily token limit
        averageResponseTime: 2500,
        successRate: 98.5,
        lastSuccessfulGeneration: new Date()
      };

      if (responseTime > 10000) {
        return {
          status: 'degraded',
          message: 'AI service response time is very slow',
          metrics: aiMetrics,
          lastChecked: new Date()
        };
      }

      // Check if we're approaching token limits
      if (aiMetrics.tokensUsed > 80000) { // Assuming 100k daily limit
        return {
          status: 'degraded',
          message: 'AI service token usage running high',
          metrics: aiMetrics,
          lastChecked: new Date()
        };
      }

      return {
        status: 'healthy',
        metrics: aiMetrics,
        lastChecked: new Date()
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        message: error instanceof Error ? error.message : 'AI service check failed',
        lastChecked: new Date()
      };
    }
  }

  /**
   * Get memory usage statistics
   */
  private async getMemoryUsage(): Promise<SystemMetrics['memoryUsage']> {
    const memUsage = process.memoryUsage();
    const totalMemory = memUsage.heapTotal + memUsage.external;
    const usedMemory = memUsage.heapUsed;
    
    return {
      used: usedMemory,
      total: totalMemory,
      percentage: Math.round((usedMemory / totalMemory) * 100),
      heapUsed: memUsage.heapUsed,
      heapTotal: memUsage.heapTotal,
      external: memUsage.external
    };
  }

  /**
   * Get storage usage statistics
   */
  private async getStorageUsage(): Promise<{ used: number; available: number; percentage: number }> {
    try {
      // This is a simplified implementation
      // In a real system, you'd use statvfs or similar to get actual disk usage
      const storagePath = config.storage.path;
      
      // Calculate directory size (simplified)
      let totalSize = 0;
      try {
        const files = await fs.readdir(storagePath, { recursive: true });
        for (const file of files) {
          try {
            const stats = await fs.stat(`${storagePath}/${file}`);
            if (stats.isFile()) {
              totalSize += stats.size;
            }
          } catch {
            // Skip files that can't be accessed
          }
        }
      } catch {
        // Directory might not exist yet
      }

      // Assume 10GB available space for this example
      const availableSpace = 10 * 1024 * 1024 * 1024; // 10GB
      const percentage = Math.round((totalSize / availableSpace) * 100);

      return {
        used: totalSize,
        available: availableSpace - totalSize,
        percentage
      };
    } catch (error) {
      throw new Error(`Failed to get storage usage: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Extract health status from promise result
   */
  private getHealthFromPromise(
    result: PromiseSettledResult<ComponentHealth>,
    componentName: string
  ): ComponentHealth {
    if (result.status === 'fulfilled') {
      return result.value;
    } else {
      return {
        status: 'unhealthy',
        message: `Health check failed: ${result.reason}`,
        lastChecked: new Date()
      };
    }
  }

  /**
   * Calculate overall system health
   */
  private calculateOverallHealth(components: SystemHealth['components']): 'healthy' | 'degraded' | 'unhealthy' {
    const statuses = Object.values(components).map(c => c.status);
    
    if (statuses.some(status => status === 'unhealthy')) {
      return 'unhealthy';
    } else if (statuses.some(status => status === 'degraded')) {
      return 'degraded';
    } else {
      return 'healthy';
    }
  }

  /**
   * Handle health changes and send notifications
   */
  private async handleHealthChanges(currentHealth: SystemHealth): Promise<void> {
    if (!this.lastHealthCheck || !this.notificationService) {
      return;
    }

    const previousHealth = this.lastHealthCheck;
    
    // Check for overall health degradation
    if (previousHealth.overall === 'healthy' && currentHealth.overall !== 'healthy') {
      await this.sendHealthAlert(
        'System Health Degraded',
        `System health changed from ${previousHealth.overall} to ${currentHealth.overall}`,
        currentHealth
      );
    }

    // Check for component failures
    for (const [componentName, currentComponent] of Object.entries(currentHealth.components)) {
      const previousComponent = previousHealth.components[componentName as keyof typeof previousHealth.components];
      
      if (previousComponent.status === 'healthy' && currentComponent.status === 'unhealthy') {
        await this.sendHealthAlert(
          `Component Failure: ${componentName}`,
          `${componentName} health changed from healthy to unhealthy: ${currentComponent.message}`,
          currentHealth
        );
      }
    }
  }

  /**
   * Send health alert notification
   */
  private async sendHealthAlert(
    title: string,
    message: string,
    health: SystemHealth
  ): Promise<void> {
    if (!this.notificationService) {
      return;
    }

    try {
      await this.notificationService.sendCriticalAlert(title, message, {
        systemHealth: health,
        timestamp: health.timestamp.toISOString()
      });
    } catch (error) {
      logger.error('Failed to send health alert', {
        title,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Get last health check result
   */
  getLastHealthCheck(): SystemHealth | undefined {
    return this.lastHealthCheck;
  }

  /**
   * Force immediate health check
   */
  async forceHealthCheck(): Promise<SystemHealth> {
    return this.performHealthCheck();
  }

  /**
   * Record request metrics for performance monitoring
   */
  recordRequest(responseTime: number): void {
    this.performanceMetrics.requestCount++;
    this.performanceMetrics.totalResponseTime += responseTime;
  }

  /**
   * Get performance metrics
   */
  private getPerformanceMetrics(): SystemMetrics['performance'] {
    const cpuUsage = process.cpuUsage();
    const cpuPercent = (cpuUsage.user + cpuUsage.system) / 1000000; // Convert to seconds
    
    // Get load average (Unix-like systems only)
    let loadAverage: number[] = [];
    try {
      const os = require('os');
      loadAverage = os.loadavg();
    } catch (error) {
      // Windows doesn't support load average
      loadAverage = [0, 0, 0];
    }

    // Calculate event loop delay (simplified)
    const eventLoopDelay = this.measureEventLoopDelay();

    return {
      cpuUsage: Math.round(cpuPercent * 100) / 100,
      loadAverage,
      uptime: process.uptime(),
      eventLoopDelay
    };
  }

  /**
   * Get network metrics
   */
  private getNetworkMetrics(): SystemMetrics['network'] {
    const now = Date.now();
    const timeSinceReset = now - this.performanceMetrics.lastResetTime;
    const minutesSinceReset = timeSinceReset / (1000 * 60);

    const requestsPerMinute = minutesSinceReset > 0 ? 
      Math.round(this.performanceMetrics.requestCount / minutesSinceReset) : 0;

    const averageResponseTime = this.performanceMetrics.requestCount > 0 ?
      Math.round(this.performanceMetrics.totalResponseTime / this.performanceMetrics.requestCount) : 0;

    // Reset metrics every hour
    if (timeSinceReset > 60 * 60 * 1000) {
      this.performanceMetrics = {
        requestCount: 0,
        totalResponseTime: 0,
        lastResetTime: now
      };
    }

    return {
      activeConnections: this.getActiveConnectionCount(),
      requestsPerMinute,
      averageResponseTime
    };
  }

  /**
   * Measure event loop delay (simplified implementation)
   */
  private measureEventLoopDelay(): number {
    const start = process.hrtime.bigint();
    setImmediate(() => {
      const delay = Number(process.hrtime.bigint() - start) / 1000000; // Convert to milliseconds
      return delay;
    });
    return 0; // Simplified - would need proper async measurement
  }

  /**
   * Get active connection count (simplified)
   */
  private getActiveConnectionCount(): number {
    // This would typically use server.getConnections() or similar
    // For now, return a mock value
    return Math.floor(Math.random() * 10) + 1;
  }

  /**
   * Get comprehensive system diagnostics
   */
  async getSystemDiagnostics(): Promise<{
    health: SystemHealth;
    metrics: SystemMetrics;
    diagnostics: {
      nodeVersion: string;
      platform: string;
      architecture: string;
      environment: string;
      timezone: string;
      processId: number;
    };
  }> {
    const [health, metrics] = await Promise.all([
      this.performHealthCheck(),
      this.getSystemMetrics()
    ]);

    return {
      health,
      metrics,
      diagnostics: {
        nodeVersion: process.version,
        platform: process.platform,
        architecture: process.arch,
        environment: process.env.NODE_ENV || 'development',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        processId: process.pid
      }
    };
  }
}

// Export singleton instance
export const systemMonitor = new SystemMonitor();