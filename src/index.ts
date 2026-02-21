import dotenv from 'dotenv';
import { createServer } from './server';
import { logger } from './utils/logger';
import { connectDatabase } from './database/connection';
import { connectRedis } from './queue/redis';
import { initializeCleanupScheduler } from './services/cleanup-scheduler';

// Load environment variables
dotenv.config();

async function bootstrap() {
  try {
    // Initialize database connection
    await connectDatabase();
    logger.info('Database connected successfully');

    // Try to initialize Redis connection (optional for development)
    let redisAvailable = false;
    try {
      await connectRedis();
      logger.info('Redis connected successfully');
      redisAvailable = true;
    } catch (redisError) {
      logger.warn('Redis connection failed, continuing without queue functionality:', redisError);
    }

    // Only initialize queue-dependent services if Redis is available
    if (redisAvailable) {
      // Try to initialize cleanup scheduler
      try {
        await initializeCleanupScheduler();
        logger.info('Cleanup scheduler initialized successfully');
      } catch (schedulerError) {
        logger.warn('Cleanup scheduler initialization failed:', schedulerError);
      }

      // Try to initialize workers
      try {
        const { initializeWorkers } = await import('./queue/workers');
        await initializeWorkers();
        logger.info('Queue workers initialized successfully');
      } catch (workersError) {
        logger.warn('Queue workers initialization failed:', workersError);
      }
    } else {
      logger.info('Skipping queue-dependent services (Redis not available)');
    }

    // Start the server
    const server = createServer();
    const port = process.env.PORT || 3000;
    
    server.listen(port, () => {
      logger.info(`Server running on port ${port}`);
      logger.info('🚀 Instagram Automation System is ready!');
      logger.info(`📊 Dashboard: http://localhost:3001`);
      logger.info(`🔧 API: http://localhost:${port}`);
      logger.info(`💚 Health Check: http://localhost:${port}/health`);
    });

  } catch (error) {
    logger.error('Failed to start application:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  process.exit(0);
});

bootstrap().catch((error) => {
  logger.error('Bootstrap failed:', error);
  process.exit(1);
});