import { AiCaptionService } from '../services/ai-caption-service';
import { DesignShot } from '../types';
import { config } from '../config';

// Mock OpenAI
jest.mock('openai', () => {
  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => ({
      chat: {
        completions: {
          create: jest.fn()
        }
      }
    }))
  };
});

describe('AiCaptionService', () => {
  let service: AiCaptionService;
  let mockDesignShot: DesignShot;

  beforeEach(() => {
    service = new AiCaptionService();
    mockDesignShot = {
      id: 'test-shot-1',
      dribbbleId: 12345,
      title: 'Amazing UI Design',
      description: 'A beautiful mobile app interface',
      imageUrl: 'https://example.com/image.jpg',
      authorName: 'John Designer',
      authorUrl: 'https://dribbble.com/johndesigner',
      likes: 150,
      views: 1000,
      comments: 25,
      createdAt: new Date(),
      aspectRatio: '1:1',
      tags: ['ui', 'mobile', 'app']
    };
  });

  describe('validateAttributionData', () => {
    it('should return true for valid attribution data', () => {
      const result = service.validateAttributionData(mockDesignShot);
      expect(result).toBe(true);
    });

    it('should return false when author name is missing', () => {
      mockDesignShot.authorName = '';
      const result = service.validateAttributionData(mockDesignShot);
      expect(result).toBe(false);
    });

    it('should return false when author URL is missing', () => {
      mockDesignShot.authorUrl = '';
      const result = service.validateAttributionData(mockDesignShot);
      expect(result).toBe(false);
    });
  });

  describe('shouldRejectContent', () => {
    it('should reject content with missing attribution', () => {
      mockDesignShot.authorName = '';
      const result = service.shouldRejectContent(mockDesignShot);
      expect(result).toBe(true);
    });

    it('should not reject content with valid attribution', () => {
      const result = service.shouldRejectContent(mockDesignShot);
      expect(result).toBe(false);
    });
  });

  describe('generateCaption', () => {
    it('should return fallback caption when OpenAI fails', async () => {
      // Mock OpenAI to throw an error
      const mockOpenAI = require('openai').default;
      const mockInstance = new mockOpenAI();
      mockInstance.chat.completions.create.mockRejectedValue(new Error('API Error'));

      const result = await service.generateCaption(mockDesignShot);

      expect(result.caption).toContain('Amazing UI Design');
      expect(result.caption).toContain('Design by John Designer');
      expect(result.caption).toContain('https://dribbble.com/johndesigner');
      expect(result.hashtags).toContain('design');
      expect(result.hashtags).toContain('ui');
      expect(result.designerAttribution).toBe('Design by John Designer');
    });

    it('should return fallback caption for missing attribution data', async () => {
      mockDesignShot.authorName = '';
      
      const result = await service.generateCaption(mockDesignShot);
      
      // Should return fallback caption instead of throwing
      expect(result.caption).toContain('Amazing UI Design');
      expect(result.designerAttribution).toBe('Design by ');
    });

    it('should generate fallback hashtags from design shot tags', async () => {
      // Mock OpenAI to fail so we get fallback
      const mockOpenAI = require('openai').default;
      const mockInstance = new mockOpenAI();
      mockInstance.chat.completions.create.mockRejectedValue(new Error('API Error'));

      const result = await service.generateCaption(mockDesignShot);

      expect(result.hashtags).toContain('ui');
      expect(result.hashtags).toContain('mobile');
      expect(result.hashtags).toContain('app');
      expect(result.hashtags).toContain('design');
      expect(result.hashtags.length).toBeLessThanOrEqual(30);
    });

    it('should limit hashtags to maximum of 30', async () => {
      // Create design shot with many tags
      mockDesignShot.tags = Array.from({ length: 50 }, (_, i) => `tag${i}`);
      
      const mockOpenAI = require('openai').default;
      const mockInstance = new mockOpenAI();
      mockInstance.chat.completions.create.mockRejectedValue(new Error('API Error'));

      const result = await service.generateCaption(mockDesignShot);

      expect(result.hashtags.length).toBeLessThanOrEqual(30);
    });
  });

  describe('fallback caption generation', () => {
    it('should include designer attribution in fallback caption', async () => {
      const mockOpenAI = require('openai').default;
      const mockInstance = new mockOpenAI();
      mockInstance.chat.completions.create.mockRejectedValue(new Error('API Error'));

      const result = await service.generateCaption(mockDesignShot);

      expect(result.caption).toContain('Design by John Designer');
      expect(result.caption).toContain('https://dribbble.com/johndesigner');
      expect(result.designerAttribution).toBe('Design by John Designer');
    });

    it('should handle missing description gracefully', async () => {
      mockDesignShot.description = null;
      
      const mockOpenAI = require('openai').default;
      const mockInstance = new mockOpenAI();
      mockInstance.chat.completions.create.mockRejectedValue(new Error('API Error'));

      const result = await service.generateCaption(mockDesignShot);

      expect(result.caption).toContain('Check out this incredible design work');
      expect(result.caption).toContain('Design by John Designer');
    });

    it('should handle missing title gracefully', async () => {
      mockDesignShot.title = '';
      
      const mockOpenAI = require('openai').default;
      const mockInstance = new mockOpenAI();
      mockInstance.chat.completions.create.mockRejectedValue(new Error('API Error'));

      const result = await service.generateCaption(mockDesignShot);

      expect(result.caption).toContain('Amazing design inspiration');
      expect(result.caption).toContain('Design by John Designer');
    });
  });
});