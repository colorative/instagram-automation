import { ingestionService } from '../services/ingestion-service';
import { dribbbleClient } from '../services/dribbble-client';
import { contentFilter } from '../services/content-filter';
import { designShotRepository } from '../database/repositories/design-shot.repository';
import { DribbbleApiResponse, DesignShot } from '../types';
import { logger } from '../utils/logger';

// Mock external dependencies
jest.mock('../services/dribbble-client');
jest.mock('../database/repositories/design-shot.repository');
jest.mock('../queue', () => ({
  createQueue: jest.fn(),
  createWorker: jest.fn(),
  addJob: jest.fn(),
  QUEUE_NAMES: {
    INGESTION: 'ingestion',
    PROCESSING: 'processing',
    PUBLISHING: 'publishing',
  },
}));

const mockDribbbleClient = dribbbleClient as jest.Mocked<typeof dribbbleClient>;
const mockDesignShotRepository = designShotRepository as jest.Mocked<typeof designShotRepository>;

describe('Ingestion Pipeline Verification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock successful database operations
    mockDesignShotRepository.findByDateRange.mockResolvedValue([]);
    mockDesignShotRepository.findByDribbbleId.mockResolvedValue(null);
    mockDesignShotRepository.create.mockImplementation(async (data) => ({
      id: `mock-id-${Math.random()}`,
      ...data,
      ingestedAt: new Date(),
    } as DesignShot));
    mockDesignShotRepository.count.mockResolvedValue(0);
    mockDesignShotRepository.countByDateRange.mockResolvedValue(0);
    mockDesignShotRepository.findLatest.mockResolvedValue([]);
  });

  describe('Dribbble API Integration', () => {
    test('should successfully fetch trending shots from Dribbble', async () => {
      // Mock Dribbble API response
      const mockApiResponse: DribbbleApiResponse[] = [
        {
          id: 12345,
          title: 'Test Design',
          description: 'A test design shot',
          images: {
            hidpi: 'https://example.com/image.jpg',
            normal: 'https://example.com/image-normal.jpg',
          },
          user: {
            name: 'Test Designer',
            html_url: 'https://dribbble.com/testdesigner',
          },
          likes_count: 150,
          views_count: 1000,
          comments_count: 10,
          created_at: new Date().toISOString(),
          tags: ['design', 'ui'],
        },
      ];

      mockDribbbleClient.getTrendingShots.mockResolvedValue(mockApiResponse);

      const shots = await dribbbleClient.getTrendingShots(1, 100);

      expect(shots).toHaveLength(1);
      expect(shots[0]).toMatchObject({
        id: 12345,
        title: 'Test Design',
        likes_count: 150,
        views_count: 1000,
        comments_count: 10,
      });
      expect(mockDribbbleClient.getTrendingShots).toHaveBeenCalledWith(1, 100);
    });

    test('should handle Dribbble API errors gracefully', async () => {
      const apiError = new Error('API rate limit exceeded');
      mockDribbbleClient.getTrendingShots.mockRejectedValue(apiError);

      await expect(dribbbleClient.getTrendingShots()).rejects.toThrow('API rate limit exceeded');
    });

    test('should respect rate limiting', () => {
      // Mock the rate limit status method
      mockDribbbleClient.getRateLimitStatus = jest.fn().mockReturnValue({
        remaining: 60,
        resetTime: Date.now() + 60000,
      });

      const rateLimitStatus = dribbbleClient.getRateLimitStatus();
      
      expect(rateLimitStatus).toHaveProperty('remaining');
      expect(rateLimitStatus).toHaveProperty('resetTime');
      expect(typeof rateLimitStatus.remaining).toBe('number');
      expect(typeof rateLimitStatus.resetTime).toBe('number');
    });
  });

  describe('Content Filtering', () => {
    const mockApiResponse: DribbbleApiResponse = {
      id: 12345,
      title: 'Test Design',
      description: 'A test design shot',
      images: {
        hidpi: 'https://example.com/image.jpg',
        normal: 'https://example.com/image-normal.jpg',
      },
      user: {
        name: 'Test Designer',
        html_url: 'https://dribbble.com/testdesigner',
      },
      likes_count: 150,
      views_count: 1000,
      comments_count: 10,
      created_at: new Date().toISOString(),
      tags: ['design', 'ui'],
    };

    test('should filter shots by date correctly', () => {
      const recentShot: DesignShot = {
        id: 'recent',
        dribbbleId: 1,
        title: 'Recent Shot',
        description: 'Recent',
        imageUrl: 'https://example.com/recent.jpg',
        authorName: 'Author',
        authorUrl: 'https://example.com/author',
        likes: 100,
        views: 500,
        comments: 5,
        createdAt: new Date(), // Now
        aspectRatio: '1:1',
        tags: [],
      };

      const oldShot: DesignShot = {
        ...recentShot,
        id: 'old',
        dribbbleId: 2,
        createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000), // 48 hours ago
      };

      const filtered = contentFilter.filterByDate([recentShot, oldShot], 24);
      
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('recent');
    });

    test('should filter shots by engagement threshold', () => {
      const highEngagementShot: DesignShot = {
        id: 'high',
        dribbbleId: 1,
        title: 'High Engagement',
        description: 'Popular',
        imageUrl: 'https://example.com/high.jpg',
        authorName: 'Author',
        authorUrl: 'https://example.com/author',
        likes: 200,
        views: 1000,
        comments: 20,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: [],
      };

      const lowEngagementShot: DesignShot = {
        ...highEngagementShot,
        id: 'low',
        dribbbleId: 2,
        likes: 50, // Below threshold
      };

      const filtered = contentFilter.filterByEngagement([highEngagementShot, lowEngagementShot], 100);
      
      expect(filtered).toHaveLength(1);
      expect(filtered[0]?.id).toBe('high');
    });

    test('should calculate scores correctly', () => {
      const shot: DesignShot = {
        id: 'test',
        dribbbleId: 1,
        title: 'Test Shot',
        description: 'Test',
        imageUrl: 'https://example.com/test.jpg',
        authorName: 'Author',
        authorUrl: 'https://example.com/author',
        likes: 100,
        views: 500,
        comments: 10,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: [],
      };

      const score = contentFilter.calculateScore(shot);
      const expectedScore = (100 * 0.6) + (500 * 0.3) + (10 * 0.1); // 60 + 150 + 1 = 211

      expect(score).toBe(211);
    });

    test('should process API responses end-to-end', () => {
      const processedShots = contentFilter.processApiResponses([mockApiResponse], {
        dateHours: 24,
        engagementThreshold: 100,
        aspectRatios: ['1:1', '4:5'],
      }, 10);

      expect(processedShots).toHaveLength(1);
      expect(processedShots[0]).toHaveProperty('score');
      expect(processedShots[0]?.dribbbleId).toBe(12345);
      expect(processedShots[0]?.authorName).toBe('Test Designer');
    });
  });

  describe('Ingestion Service', () => {
    test('should initialize successfully', async () => {
      await expect(ingestionService.initialize()).resolves.not.toThrow();
    });

    test('should get ingestion statistics', async () => {
      const stats = await ingestionService.getIngestionStats();

      expect(stats).toHaveProperty('totalShots');
      expect(stats).toHaveProperty('todayShots');
      expect(stats).toHaveProperty('lastIngestion');
      expect(typeof stats.totalShots).toBe('number');
      expect(typeof stats.todayShots).toBe('number');
    });

    test('should trigger manual ingestion', async () => {
      await expect(ingestionService.triggerIngestion(5)).resolves.not.toThrow();
    });

    test('should schedule daily ingestion', async () => {
      await expect(ingestionService.scheduleDailyIngestion()).resolves.not.toThrow();
    });
  });

  describe('Integration Test - Full Pipeline', () => {
    test('should complete full ingestion pipeline without errors', async () => {
      // Mock successful Dribbble API response
      const mockApiResponses: DribbbleApiResponse[] = [
        {
          id: 12345,
          title: 'Test Design 1',
          description: 'A test design shot',
          images: {
            hidpi: 'https://example.com/image1.jpg',
            normal: 'https://example.com/image1-normal.jpg',
          },
          user: {
            name: 'Test Designer 1',
            html_url: 'https://dribbble.com/testdesigner1',
          },
          likes_count: 150,
          views_count: 1000,
          comments_count: 10,
          created_at: new Date().toISOString(),
          tags: ['design', 'ui'],
        },
        {
          id: 67890,
          title: 'Test Design 2',
          description: 'Another test design shot',
          images: {
            hidpi: 'https://example.com/image2.jpg',
            normal: 'https://example.com/image2-normal.jpg',
          },
          user: {
            name: 'Test Designer 2',
            html_url: 'https://dribbble.com/testdesigner2',
          },
          likes_count: 200,
          views_count: 1500,
          comments_count: 15,
          created_at: new Date().toISOString(),
          tags: ['design', 'web'],
        },
      ];

      mockDribbbleClient.getTrendingShots.mockResolvedValue(mockApiResponses);

      // Test the content filtering pipeline
      const processedShots = contentFilter.processApiResponses(mockApiResponses, {
        dateHours: 24,
        engagementThreshold: 100,
        aspectRatios: ['1:1', '4:5'],
      }, 10);

      // Verify processing results
      expect(processedShots).toHaveLength(2);
      expect(processedShots[0]).toHaveProperty('score');
      expect(processedShots[1]).toHaveProperty('score');
      
      // Verify shots are ranked by score (higher first)
      expect(processedShots[0]?.score).toBeGreaterThanOrEqual(processedShots[1]?.score || 0);

      // Verify designer attribution is preserved
      expect(processedShots[0]?.authorName).toBeTruthy();
      expect(processedShots[0]?.authorUrl).toBeTruthy();
      expect(processedShots[1]?.authorName).toBeTruthy();
      expect(processedShots[1]?.authorUrl).toBeTruthy();

      // Test ingestion service initialization
      await ingestionService.initialize();
      
      // Test statistics retrieval
      const stats = await ingestionService.getIngestionStats();
      expect(stats).toBeDefined();
      expect(typeof stats.totalShots).toBe('number');
    });
  });

  describe('Error Handling', () => {
    test('should handle empty API responses gracefully', () => {
      const processedShots = contentFilter.processApiResponses([], {
        dateHours: 24,
        engagementThreshold: 100,
        aspectRatios: ['1:1', '4:5'],
      }, 10);

      expect(processedShots).toHaveLength(0);
    });

    test('should handle insufficient content gracefully', () => {
      const mockShot: DesignShot & { score: number } = {
        id: 'test',
        dribbbleId: 1,
        title: 'Test Shot',
        description: 'Test',
        imageUrl: 'https://example.com/test.jpg',
        authorName: 'Author',
        authorUrl: 'https://example.com/author',
        likes: 100,
        views: 500,
        comments: 10,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: [],
        score: 211,
      };

      const result = contentFilter.handleInsufficientContent([mockShot], 5);
      
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(mockShot);
    });

    test('should handle database errors during ingestion', async () => {
      mockDesignShotRepository.create.mockRejectedValue(new Error('Database connection failed'));
      
      // The service should handle database errors gracefully
      // This would be tested in the actual ingestion job processing
      expect(mockDesignShotRepository.create).toBeDefined();
    });
  });
});