import * as fc from 'fast-check';

// Property-based testing generators for domain objects
export const designShotArbitrary = fc.record({
  id: fc.uuid(),
  dribbbleId: fc.integer({ min: 1, max: 999999 }),
  title: fc.string({ minLength: 1, maxLength: 255 }),
  description: fc.option(fc.string({ maxLength: 1000 })),
  imageUrl: fc.webUrl(),
  authorName: fc.string({ minLength: 1, maxLength: 100 }),
  authorUrl: fc.webUrl(),
  likes: fc.integer({ min: 0, max: 10000 }),
  views: fc.integer({ min: 0, max: 100000 }),
  comments: fc.integer({ min: 0, max: 1000 }),
  createdAt: fc.date(),
  aspectRatio: fc.constantFrom('1:1', '4:5'),
  tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 10 }),
});

export const postItemArbitrary = fc.record({
  id: fc.uuid(),
  designShotId: fc.uuid(),
  status: fc.constantFrom('draft', 'pending_review', 'scheduled', 'posted', 'failed', 'rejected'),
  score: fc.float({ min: 0, max: 10000, noNaN: true }),
  caption: fc.string({ minLength: 1, maxLength: 2200 }),
  hashtags: fc.array(fc.string({ minLength: 1, maxLength: 30 }), { maxLength: 30 }),
  localImagePath: fc.option(fc.string()),
  scheduledAt: fc.option(fc.date()),
  publishedAt: fc.option(fc.date()),
  instagramPostId: fc.option(fc.string()),
  errorMessage: fc.option(fc.string()),
  retryCount: fc.integer({ min: 0, max: 10 }),
  createdAt: fc.date(),
  updatedAt: fc.date(),
});

// Engagement metrics generator for scoring tests
export const engagementMetricsArbitrary = fc.record({
  likes: fc.integer({ min: 0, max: 10000 }),
  views: fc.integer({ min: 0, max: 100000 }),
  comments: fc.integer({ min: 0, max: 1000 }),
});

// Time window generator for scheduling tests
export const timeWindowArbitrary = fc.record({
  start: fc.integer({ min: 0, max: 23 }), // hour of day
  end: fc.integer({ min: 0, max: 23 }),   // hour of day
});

// API response generators
export const dribbbleApiResponseArbitrary = fc.record({
  id: fc.integer({ min: 1, max: 999999 }),
  title: fc.string({ minLength: 1, maxLength: 255 }),
  description: fc.option(fc.string()),
  images: fc.record({
    hidpi: fc.option(fc.webUrl()),
    normal: fc.webUrl(),
  }),
  user: fc.record({
    name: fc.string({ minLength: 1, maxLength: 100 }),
    html_url: fc.webUrl(),
  }),
  likes_count: fc.integer({ min: 0, max: 10000 }),
  views_count: fc.integer({ min: 0, max: 100000 }),
  comments_count: fc.integer({ min: 0, max: 1000 }),
  created_at: fc.date().map(d => d.toISOString()),
  tags: fc.array(fc.string({ minLength: 1, maxLength: 20 })),
});

// Test data factories
export class TestDataFactory {
  static createDesignShot(overrides: Partial<any> = {}) {
    return {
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
    };
  }

  static createPostItem(overrides: Partial<any> = {}) {
    return {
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
    };
  }

  static createEngagementMetrics(overrides: Partial<any> = {}) {
    return {
      likes: 150,
      views: 1000,
      comments: 25,
      ...overrides,
    };
  }
}

// Property test configuration
export const propertyTestConfig = {
  numRuns: 100,
  timeout: 5000,
  seed: 42, // For reproducible tests
};