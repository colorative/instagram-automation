import Redis from 'ioredis';
import { config } from '../config';
import { logger } from '../utils/logger';

let redis: Redis | null = null;

export async function connectRedis(): Promise<Redis> {
  if (redis) {
    return redis;
  }

  try {
    const redisOptions = {
      enableReadyCheck: false,
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    };

    if (config.redis.url) {
      redis = new Redis(config.redis.url, redisOptions);
    } else {
      const connectionConfig = {
        host: config.redis.host,
        port: config.redis.port,
        ...redisOptions,
        ...(config.redis.password && { password: config.redis.password }),
      };
      redis = new Redis(connectionConfig);
    }

    // Test the connection
    await redis.ping();
    
    redis.on('connect', () => {
      logger.info('Redis connected');
    });

    redis.on('error', (error) => {
      logger.error('Redis connection error:', error);
    });

    redis.on('close', () => {
      logger.warn('Redis connection closed');
    });

    logger.info('Redis connection established');
    return redis;
  } catch (error) {
    logger.error('Failed to connect to Redis:', error);
    throw error;
  }
}

export async function getRedis(): Promise<Redis> {
  if (!redis) {
    throw new Error('Redis not connected. Call connectRedis() first.');
  }
  return redis;
}

export async function closeRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
    logger.info('Redis connection closed');
  }
}