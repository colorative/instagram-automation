import express, { Request, Response } from 'express';
import { logger } from './utils/logger';
import { systemMonitor } from './services/system-monitor';
import { errorManagementService } from './services/error-management';
import { degradationService } from './services/degradation-service';
import { errorHandler } from './services/error-handler';
import { requestIdMiddleware, errorMiddleware, asyncHandler, healthCheckErrorHandler } from './middleware/error-middleware';

export function createServer() {
  const app = express();

  // Middleware
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Basic health check endpoint
  app.get('/health', asyncHandler(async (req: Request, res: Response) => {
    try {
      const health = await systemMonitor.performHealthCheck();
      const statusCode = health.overall === 'healthy' ? 200 : 
                        health.overall === 'degraded' ? 200 : 503;
      
      res.status(statusCode).json({
        status: health.overall,
        timestamp: health.timestamp.toISOString(),
        uptime: process.uptime(),
        version: process.env.npm_package_version || '1.0.0'
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'health_check');
      res.status(503).json({
        status: 'unhealthy',
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  // Detailed health check endpoint
  app.get('/health/detailed', asyncHandler(async (req: Request, res: Response) => {
    try {
      const health = await systemMonitor.performHealthCheck();
      const metrics = await systemMonitor.getSystemMetrics();
      const systemStatus = await errorManagementService.getSystemStatus();
      
      const statusCode = health.overall === 'healthy' ? 200 : 
                        health.overall === 'degraded' ? 200 : 503;

      res.status(statusCode).json({
        status: health.overall,
        timestamp: health.timestamp.toISOString(),
        uptime: process.uptime(),
        version: process.env.npm_package_version || '1.0.0',
        components: health.components,
        metrics,
        systemStatus: {
          degradationMode: systemStatus.degradationMode,
          errorStats: systemStatus.errorStats
        }
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'detailed_health_check');
      res.status(503).json({
        status: 'unhealthy',
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  // Component-specific health checks
  app.get('/health/database', asyncHandler(async (req: Request, res: Response) => {
    try {
      const health = await systemMonitor.performHealthCheck();
      const component = health.components.database;
      
      const statusCode = component.status === 'healthy' ? 200 : 
                        component.status === 'degraded' ? 200 : 503;

      res.status(statusCode).json({
        status: component.status,
        message: component.message,
        metrics: component.metrics,
        lastChecked: component.lastChecked.toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'database_health');
      res.status(503).json({
        status: 'unhealthy',
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  app.get('/health/redis', asyncHandler(async (req: Request, res: Response) => {
    try {
      const health = await systemMonitor.performHealthCheck();
      const component = health.components.redis;
      
      const statusCode = component.status === 'healthy' ? 200 : 
                        component.status === 'degraded' ? 200 : 503;

      res.status(statusCode).json({
        status: component.status,
        message: component.message,
        metrics: component.metrics,
        lastChecked: component.lastChecked.toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'redis_health');
      res.status(503).json({
        status: 'unhealthy',
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  app.get('/health/storage', asyncHandler(async (req: Request, res: Response) => {
    try {
      const health = await systemMonitor.performHealthCheck();
      const component = health.components.storage;
      
      const statusCode = component.status === 'healthy' ? 200 : 
                        component.status === 'degraded' ? 200 : 503;

      res.status(statusCode).json({
        status: component.status,
        message: component.message,
        metrics: component.metrics,
        lastChecked: component.lastChecked.toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'storage_health');
      res.status(503).json({
        status: 'unhealthy',
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  app.get('/health/apis', asyncHandler(async (req: Request, res: Response) => {
    try {
      const health = await systemMonitor.performHealthCheck();
      const apis = {
        dribbble: health.components.dribbbleApi,
        instagram: health.components.instagramApi,
        aiService: health.components.aiService
      };
      
      const allHealthy = Object.values(apis).every(api => api.status === 'healthy');
      const statusCode = allHealthy ? 200 : 503;

      res.status(statusCode).json({
        status: allHealthy ? 'healthy' : 'degraded',
        apis,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'apis_health');
      res.status(503).json({
        status: 'unhealthy',
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  // System metrics endpoint
  app.get('/metrics', asyncHandler(async (req: Request, res: Response) => {
    try {
      const metrics = await systemMonitor.getSystemMetrics();
      const errorStats = errorHandler.getErrorStats();
      const degradationStats = degradationService.getDegradationStats();

      res.json({
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        system: metrics,
        errors: errorStats,
        degradation: degradationStats,
        process: {
          pid: process.pid,
          memory: process.memoryUsage(),
          cpu: process.cpuUsage()
        }
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'metrics');
      res.status(500).json({
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  // System status endpoint
  app.get('/status', asyncHandler(async (req: Request, res: Response) => {
    try {
      const status = await errorManagementService.getSystemStatus();
      res.json({
        ...status,
        timestamp: new Date().toISOString(),
        uptime: process.uptime()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'system_status');
      res.status(500).json({
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  // Backup endpoints (temporarily disabled - backup service not implemented)
  /*
  app.post('/admin/backup', asyncHandler(async (req: Request, res: Response) => {
    try {
      const backupId = await backupService.createBackup();
      res.json({
        success: true,
        backupId,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'backup_creation');
      res.status(500).json({
        success: false,
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  app.get('/admin/backups', asyncHandler(async (req: Request, res: Response) => {
    try {
      const backups = await backupService.listBackups();
      res.json({
        backups,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'backup_listing');
      res.status(500).json({
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  app.post('/admin/restore/:backupId', asyncHandler(async (req: Request, res: Response) => {
    try {
      const { backupId } = req.params;
      if (!backupId) {
        res.status(400).json({
          success: false,
          error: 'Backup ID is required',
          timestamp: new Date().toISOString()
        });
        return;
      }
      
      const result = await backupService.restoreBackup(backupId);
      res.json({
        success: result,
        backupId,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'backup_restore');
      res.status(500).json({
        success: false,
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));
  */

  // Recovery endpoints
  app.post('/admin/recovery/attempt', asyncHandler(async (req: Request, res: Response) => {
    try {
      const recovered = await errorManagementService.attemptRecovery();
      res.json({
        success: recovered,
        message: recovered ? 'Recovery successful' : 'Recovery conditions not met',
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'recovery_attempt');
      res.status(500).json({
        success: false,
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  app.post('/admin/degradation/:mode', asyncHandler(async (req: Request, res: Response) => {
    try {
      const { mode } = req.params;
      const { reason, affectedComponents } = req.body;
      
      await errorManagementService.triggerDegradationMode(
        mode as any,
        reason || 'Manual trigger',
        affectedComponents || []
      );
      
      res.json({
        success: true,
        mode,
        reason,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      const healthResult = await healthCheckErrorHandler(error as Error, 'degradation_trigger');
      res.status(500).json({
        success: false,
        error: healthResult.error,
        timestamp: new Date().toISOString()
      });
    }
  }));

  // API routes placeholder
  app.get('/api', (req, res) => {
    res.json({ message: 'Instagram Automation System API' });
  });

  // Error handling middleware
  app.use(errorMiddleware);

  // 404 handler
  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}