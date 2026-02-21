import { InstagramClient } from '../services/instagram-client';
import { SchedulingService } from '../services/scheduling-service';
import { PublishingService } from '../services/publishing-service';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { PostStatus, PostItem } from '../types';

// Mock the config
jest.mock('../config', () => ({
  config: {
    apis: {
      instagram: {
        accessToken: 'test-token',
        businessAccountId: 'test-account-id',
        rateLimit: 200,
        maxPostsPerDay: 50
      }
    },
    automation: {
      minSpacingHours: 4
    }
  }
}));

// Mock the logger
jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  }
}));

// Mock fetch globally
global.fetch = jest.fn();

describe('Instagram Publishing Integration', () => {
  let mockPostItemRepository: jest.Mocked<PostItemRepository>;
  let instagramClient: InstagramClient;
  let schedulingService: SchedulingService;
  let publishingService: PublishingService;

  const mockPostItem: PostItem = {
    id: 'post-1',
    designShotId: 'design-1',
    status: PostStatus.SCHEDULED,
    score: 100,
    caption: 'Test caption with designer attribution',
    hashtags: ['design', 'ui'],
    localImagePath: '/path/to/image.jpg',
    scheduledAt: new Date(),
    publishedAt: null,
    instagramPostId: null,
    errorMessage: null,
    retryCount: 0,
    createdAt: new Date(),
    updatedAt: new Date()
  };

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock PostItemRepository
    mockPostItemRepository = {
      findById: jest.fn(),
      update: jest.fn(),
      findByStatus: jest.fn(),
      findByDateRange: jest.fn(),
    } as any;

    // Create service instances
    instagramClient = new InstagramClient();
    schedulingService = new SchedulingService(mockPostItemRepository);
    publishingService = new PublishingService(
      mockPostItemRepository,
      instagramClient,
      schedulingService
    );
  });

  describe('InstagramClient', () => {
    it('should check rate limits correctly', () => {
      expect(instagramClient.canMakeRequest()).toBe(true);
      expect(instagramClient.canMakePost()).toBe(true);
    });

    it('should get rate limit reset time', () => {
      const resetTime = instagramClient.getRateLimitResetTime();
      expect(resetTime).toBeInstanceOf(Date);
      expect(resetTime.getTime()).toBeGreaterThan(Date.now());
    });

    it('should test connection', async () => {
      // Mock successful API response
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: 'test-account-id',
          username: 'test_account',
          name: 'Test Account'
        })
      });

      const result = await instagramClient.testConnection();
      expect(result).toBe(true);
    });

    it('should handle connection test failure', async () => {
      // Mock failed API response
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized'
      });

      const result = await instagramClient.testConnection();
      expect(result).toBe(false);
    });
  });

  describe('SchedulingService', () => {
    it('should validate schedule time within posting windows', () => {
      const morningTime = new Date();
      morningTime.setUTCHours(10, 0, 0, 0); // 10 AM UTC

      const result = schedulingService.validateScheduleTime(morningTime);
      expect(result).toBe(true);
    });

    it('should reject schedule time outside posting windows', () => {
      const nightTime = new Date();
      nightTime.setUTCHours(3, 0, 0, 0); // 3 AM UTC

      const result = schedulingService.validateScheduleTime(nightTime);
      expect(result).toBe(false);
    });

    it('should validate minimum spacing between posts', async () => {
      const scheduledTime = new Date();
      scheduledTime.setUTCHours(10, 0, 0, 0);

      // Mock no existing posts
      mockPostItemRepository.findByDateRange.mockResolvedValue([]);

      const result = await schedulingService.validateMinimumSpacing(scheduledTime);
      expect(result).toBe(true);
    });

    it('should reject posts that violate minimum spacing', async () => {
      const scheduledTime = new Date();
      scheduledTime.setUTCHours(10, 0, 0, 0);

      const existingPost = {
        ...mockPostItem,
        scheduledAt: new Date(scheduledTime.getTime() - 2 * 60 * 60 * 1000) // 2 hours earlier
      };

      mockPostItemRepository.findByDateRange.mockResolvedValue([existingPost]);

      const result = await schedulingService.validateMinimumSpacing(scheduledTime);
      expect(result).toBe(false);
    });

    it('should get posts ready for publishing', async () => {
      const readyPost = {
        ...mockPostItem,
        scheduledAt: new Date(Date.now() - 60000) // 1 minute ago
      };

      mockPostItemRepository.findByStatus.mockResolvedValue([readyPost]);

      const result = await schedulingService.getPostsReadyForPublishing();
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(readyPost);
    });
  });

  describe('PublishingService', () => {
    it('should validate post for publishing', async () => {
      const validPost = {
        ...mockPostItem,
        scheduledAt: new Date(Date.now() - 60000) // 1 minute ago
      };

      mockPostItemRepository.findById.mockResolvedValue(validPost);

      // Mock successful Instagram API calls
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'media-123' })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'post-123' })
        });

      mockPostItemRepository.update.mockResolvedValue({
        ...validPost,
        status: PostStatus.POSTED,
        instagramPostId: 'post-123'
      });

      const result = await publishingService.publishPost('post-1');

      expect(result.success).toBe(true);
      expect(result.instagramPostId).toBe('post-123');
      expect(mockPostItemRepository.update).toHaveBeenCalledWith('post-1', {
        status: PostStatus.POSTED,
        publishedAt: expect.any(Date),
        instagramPostId: 'post-123',
        errorMessage: null
      });
    });

    it('should handle publishing failure with retry', async () => {
      const validPost = {
        ...mockPostItem,
        scheduledAt: new Date(Date.now() - 60000)
      };

      mockPostItemRepository.findById.mockResolvedValue(validPost);

      // Mock failed Instagram API calls
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal Server Error'
      });

      mockPostItemRepository.update.mockResolvedValue({
        ...validPost,
        status: PostStatus.FAILED
      });

      const result = await publishingService.publishPost('post-1', {
        maxRetries: 1, // Reduce retries for testing
        baseDelayMs: 10, // Reduce delay for testing
        maxDelayMs: 100
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('HTTP 500');
      expect(result.retryCount).toBeGreaterThan(0);
    });

    it('should get publishing statistics', async () => {
      const posts = [
        { ...mockPostItem, status: PostStatus.POSTED, retryCount: 0 },
        { ...mockPostItem, status: PostStatus.POSTED, retryCount: 1 },
        { ...mockPostItem, status: PostStatus.FAILED, retryCount: 3 }
      ];

      mockPostItemRepository.findByDateRange.mockResolvedValue(posts);

      const stats = await publishingService.getPublishingStats(7);

      expect(stats.totalPosts).toBe(3);
      expect(stats.successfulPosts).toBe(2);
      expect(stats.failedPosts).toBe(1);
      expect(stats.averageRetries).toBe(1.33);
    });
  });

  describe('Integration Tests', () => {
    it('should handle complete publishing workflow', async () => {
      const draftPost = { ...mockPostItem, status: PostStatus.DRAFT };
      const scheduledPost = { ...mockPostItem, status: PostStatus.SCHEDULED };
      const publishedPost = { ...mockPostItem, status: PostStatus.POSTED, instagramPostId: 'ig-123' };

      mockPostItemRepository.findById.mockResolvedValue(scheduledPost);
      mockPostItemRepository.update.mockResolvedValue(publishedPost);

      // Mock successful Instagram API calls
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'media-123' })
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ id: 'ig-123' })
        });

      const result = await publishingService.publishPost('post-1');

      expect(result.success).toBe(true);
      expect(result.instagramPostId).toBe('ig-123');
    });

    it('should handle rate limit exceeded scenario', async () => {
      const validPost = {
        ...mockPostItem,
        scheduledAt: new Date(Date.now() - 60000)
      };

      mockPostItemRepository.findById.mockResolvedValue(validPost);

      // Mock rate limit error
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => JSON.stringify({
          error: {
            message: 'Rate limit exceeded',
            code: 4
          }
        })
      });

      mockPostItemRepository.update.mockResolvedValue({
        ...validPost,
        status: PostStatus.FAILED
      });

      const result = await publishingService.publishPost('post-1', {
        maxRetries: 1, // Reduce retries for testing
        baseDelayMs: 10, // Reduce delay for testing
        maxDelayMs: 100,
        retryOnRateLimit: false // Don't retry on rate limit for this test
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Rate limit exceeded');
    });
  });
});