import dotenv from 'dotenv';

// Load test environment variables
dotenv.config({ path: '.env.test' });

// Set test environment
process.env.NODE_ENV = 'test';

// Mock external services for testing
jest.mock('../config', () => ({
  config: {
    database: {
      url: 'postgresql://test:test@localhost:5432/instagram_automation_test',
      host: 'localhost',
      port: 5432,
      name: 'instagram_automation_test',
      user: 'test',
      password: 'test',
    },
    redis: {
      host: 'localhost',
      port: 6379,
    },
    apis: {
      dribbble: {
        apiKey: 'test-dribbble-key',
        rateLimit: 60,
      },
      instagram: {
        accessToken: 'test-instagram-token',
        businessAccountId: 'test-business-id',
        rateLimit: 200,
        maxPostsPerDay: 50,
      },
      openai: {
        apiKey: 'test-openai-key',
        model: 'gpt-3.5-turbo',
        maxTokens: 500,
        temperature: 0.7,
      },
    },
    app: {
      nodeEnv: 'test' as const,
      port: 3001,
      logLevel: 'error' as const,
    },
    automation: {
      mode: 'review' as const,
      likesThreshold: 100,
      maxShotsPerDay: 10,
      maxPostsPerDay: 5,
      minSpacingHours: 4,
    },
    storage: {
      path: './test-storage',
      retentionDays: 30,
      maxFileSize: 10485760,
    },
    security: {
      jwtSecret: 'test-jwt-secret',
      sessionSecret: 'test-session-secret',
    },
  },
}));

// Global test timeout
jest.setTimeout(30000);

// Clean up after each test
afterEach(() => {
  jest.clearAllMocks();
});

// Declare global types for TypeScript
declare global {
  var testUtils: {
    createMockDesignShot: (overrides?: Record<string, unknown>) => any;
    createMockPostItem: (overrides?: Record<string, unknown>) => any;
  };
}

// Global test utilities
(global as any).testUtils = {
  createMockDesignShot: (overrides = {}) => ({
    id: 'test-id',
    dribbbleId: 12345,
    title: 'Test Design',
    description: 'A test design shot',
    imageUrl: 'https://example.com/image.jpg',
    authorName: 'Test Author',
    authorUrl: 'https://dribbble.com/testauthor',
    likes: 150,
    views: 1000,
    comments: 25,
    createdAt: new Date(),
    aspectRatio: '1:1' as const,
    tags: ['design', 'ui'],
    ...overrides,
  }),
  
  createMockPostItem: (overrides = {}) => ({
    id: 'test-post-id',
    designShotId: 'test-design-id',
    status: 'draft' as const,
    score: 125.5,
    caption: 'Test caption with #design #ui',
    hashtags: ['design', 'ui'],
    localImagePath: '/test/path/image.jpg',
    retryCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }),
};