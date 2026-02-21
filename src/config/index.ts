import { z } from 'zod';
import { config as dotenvConfig } from 'dotenv';

// Load environment variables
dotenvConfig();

const configSchema = z.object({
  // Database - supports both PostgreSQL and Supabase
  database: z.object({
    url: z.string(),
    host: z.string().default('localhost'),
    port: z.number().default(5432),
    name: z.string(),
    user: z.string(),
    password: z.string(),
    // Supabase specific
    supabaseUrl: z.string().optional(),
    supabaseAnonKey: z.string().optional(),
    supabaseServiceKey: z.string().optional(),
    useSupabase: z.boolean().default(false),
  }),

  // Redis
  redis: z.object({
    url: z.string().optional(),
    host: z.string().default('localhost'),
    port: z.number().default(6379),
    password: z.string().optional(),
  }),

  // External APIs
  apis: z.object({
    dribbble: z.object({
      clientId: z.string().optional(),
      clientSecret: z.string().optional(),
      rateLimit: z.number().default(60), // requests per minute
    }),
    instagram: z.object({
      accessToken: z.string().optional(),
      businessAccountId: z.string().optional(),
      rateLimit: z.number().default(200), // requests per hour
      maxPostsPerDay: z.number().default(50),
    }),
    openai: z.object({
      apiKey: z.string().optional(),
      model: z.string().default('gpt-3.5-turbo'),
      maxTokens: z.number().default(500),
      temperature: z.number().default(0.7),
    }),
    gemini: z.object({
      apiKey: z.string().optional(),
      model: z.string().default('gemini-pro'),
      maxTokens: z.number().default(500),
      temperature: z.number().default(0.7),
    }),
    deepseek: z.object({
      apiKey: z.string().optional(),
      model: z.string().default('deepseek-chat'),
      maxTokens: z.number().default(500),
      temperature: z.number().default(0.7),
    }),
  }),

  // Application
  app: z.object({
    nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
    port: z.number().default(3000),
    logLevel: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  }),

  // Automation
  automation: z.object({
    mode: z.enum(['automatic', 'review']).default('review'),
    likesThreshold: z.number().default(100),
    maxShotsPerDay: z.number().default(10),
    maxPostsPerDay: z.number().default(5),
    minSpacingHours: z.number().default(4),
  }),

  // Storage
  storage: z.object({
    path: z.string().default('./storage'),
    retentionDays: z.number().default(30),
    maxFileSize: z.number().default(10485760), // 10MB
  }),

  // Security
  security: z.object({
    jwtSecret: z.string(),
    sessionSecret: z.string(),
  }),
});

export type Config = z.infer<typeof configSchema>;

function loadConfig(): Config {
  const rawConfig = {
    database: {
      url: process.env.USE_SUPABASE === 'true' 
        ? (process.env.SUPABASE_DATABASE_URL || '') 
        : (process.env.DATABASE_URL || ''),
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      name: process.env.DB_NAME || '',
      user: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
      // Supabase specific
      supabaseUrl: process.env.SUPABASE_URL,
      supabaseAnonKey: process.env.SUPABASE_ANON_KEY,
      supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      useSupabase: process.env.USE_SUPABASE === 'true',
    },
    redis: {
      url: process.env.REDIS_URL,
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD,
    },
    apis: {
      dribbble: {
        clientId: process.env.DRIBBBLE_CLIENT_ID || '',
        clientSecret: process.env.DRIBBBLE_CLIENT_SECRET || '',
        rateLimit: parseInt(process.env.DRIBBBLE_RATE_LIMIT || '60', 10),
      },
      instagram: {
        accessToken: process.env.INSTAGRAM_ACCESS_TOKEN || '',
        businessAccountId: process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID || '',
        rateLimit: parseInt(process.env.INSTAGRAM_RATE_LIMIT || '200', 10),
        maxPostsPerDay: parseInt(process.env.MAX_POSTS_PER_DAY || '50', 10),
      },
      openai: {
        apiKey: process.env.OPENAI_API_KEY || '',
        model: process.env.OPENAI_MODEL || 'gpt-3.5-turbo',
        maxTokens: parseInt(process.env.OPENAI_MAX_TOKENS || '500', 10),
        temperature: parseFloat(process.env.OPENAI_TEMPERATURE || '0.7'),
      },
      gemini: {
        apiKey: process.env.GEMINI_API_KEY || '',
        model: process.env.GEMINI_MODEL || 'gemini-pro',
        maxTokens: parseInt(process.env.GEMINI_MAX_TOKENS || '500', 10),
        temperature: parseFloat(process.env.GEMINI_TEMPERATURE || '0.7'),
      },
      deepseek: {
        apiKey: process.env.DEEPSEEK_API_KEY || '',
        model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
        maxTokens: parseInt(process.env.DEEPSEEK_MAX_TOKENS || '500', 10),
        temperature: parseFloat(process.env.DEEPSEEK_TEMPERATURE || '0.7'),
      },
    },
    app: {
      nodeEnv: (process.env.NODE_ENV as 'development' | 'production' | 'test') || 'development',
      port: parseInt(process.env.PORT || '3000', 10),
      logLevel: (process.env.LOG_LEVEL as 'error' | 'warn' | 'info' | 'debug') || 'info',
    },
    automation: {
      mode: (process.env.AUTOMATION_MODE as 'automatic' | 'review') || 'review',
      likesThreshold: parseInt(process.env.LIKES_THRESHOLD || '100', 10),
      maxShotsPerDay: parseInt(process.env.MAX_SHOTS_PER_DAY || '10', 10),
      maxPostsPerDay: parseInt(process.env.MAX_POSTS_PER_DAY || '5', 10),
      minSpacingHours: parseInt(process.env.MIN_SPACING_HOURS || '4', 10),
    },
    storage: {
      path: process.env.STORAGE_PATH || './storage',
      retentionDays: parseInt(process.env.RETENTION_DAYS || '30', 10),
      maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '10485760', 10),
    },
    security: {
      jwtSecret: process.env.JWT_SECRET || '',
      sessionSecret: process.env.SESSION_SECRET || '',
    },
  };

  return configSchema.parse(rawConfig);
}

export const config = loadConfig();