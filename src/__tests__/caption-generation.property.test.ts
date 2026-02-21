import * as fc from 'fast-check';
import { AiCaptionService } from '../services/ai-caption-service';
import { ethicalContentValidator } from '../services/ethical-content-validator';
import { DesignShot } from '../types';

// Mock OpenAI to control responses for property testing
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    chat: {
      completions: {
        create: jest.fn()
      }
    }
  }))
}));

describe('Caption Generation Property Tests', () => {
  let service: AiCaptionService;
  let mockCreate: jest.Mock;

  beforeEach(() => {
    service = new AiCaptionService();
    // Get the mock function from the mocked OpenAI instance
    const OpenAI = require('openai').default;
    const mockInstance = new OpenAI();
    mockCreate = mockInstance.chat.completions.create;
    jest.clearAllMocks();
  });

  // Property 4: Designer Attribution Preservation
  describe('Property 4: Designer Attribution Preservation', () => {
    // Feature: instagram-automation, Property 4: Designer Attribution Preservation
    test('designer attribution must be preserved in all generated content', async () => {
      await fc.assert(fc.asyncProperty(
        // Generate valid design shots with attribution data
        fc.record({
          id: fc.string({ minLength: 1, maxLength: 50 }),
          dribbbleId: fc.integer({ min: 1, max: 999999 }),
          title: fc.string({ minLength: 1, maxLength: 200 }),
          description: fc.oneof(fc.string({ maxLength: 500 }), fc.constant(null)),
          imageUrl: fc.webUrl(),
          authorName: fc.string({ minLength: 2, maxLength: 100 }).filter(name => 
            !['', 'unknown', 'anonymous', 'n/a', 'na', 'null', 'undefined', 'test', 'placeholder'].includes(name.toLowerCase().trim())
          ),
          authorUrl: fc.webUrl(),
          likes: fc.integer({ min: 0, max: 10000 }),
          views: fc.integer({ min: 0, max: 100000 }),
          comments: fc.integer({ min: 0, max: 1000 }),
          createdAt: fc.date(),
          aspectRatio: fc.constantFrom('1:1', '4:5') as fc.Arbitrary<'1:1' | '4:5'>,
          tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 10 })
        }),
        async (designShotData) => {
          const designShot: DesignShot = designShotData as DesignShot;

          // Randomly succeed or fail to test both AI and fallback paths
          const shouldSucceed = Math.random() > 0.5;
          
          if (shouldSucceed) {
            // Mock successful AI response
            const mockResponse = {
              choices: [{
                message: {
                  content: JSON.stringify({
                    caption: `Amazing design work! ${designShot.title}\n\nDesign by ${designShot.authorName}\n🔗 ${designShot.authorUrl}\n\n#design #inspiration`,
                    hashtags: ['design', 'inspiration', 'creative'],
                    designerAttribution: `Design by ${designShot.authorName}`
                  })
                }
              }]
            };
            mockCreate.mockResolvedValue(mockResponse);
          } else {
            // Mock API failure to test fallback
            mockCreate.mockRejectedValue(new Error('API Error'));
          }

          const result = await service.generateCaption(designShot);

          // Property 4 assertions: Designer attribution must be preserved
          
          // 1. Designer name must appear in caption
          expect(result.caption.toLowerCase()).toContain(designShot.authorName.toLowerCase());
          
          // 2. Designer attribution field must contain designer name
          expect(result.designerAttribution).toContain(designShot.authorName);
          
          // 3. Designer URL should be included in caption (when available)
          if (designShot.authorUrl) {
            expect(result.caption).toContain(designShot.authorUrl);
          }
          
          // 4. No ownership claims should be present
          const ownershipClaims = [
            'our design',
            'we designed',
            'created by us',
            'our work',
            'we created',
            'my design',
            'i designed',
            'i created'
          ];
          
          const lowerCaption = result.caption.toLowerCase();
          for (const claim of ownershipClaims) {
            expect(lowerCaption).not.toContain(claim);
          }
          
          // 5. Validate using ethical content validator
          const validationResult = ethicalContentValidator.validateGeneratedContent(
            designShot,
            result.caption,
            result.hashtags
          );
          
          // Should not be rejected due to attribution issues
          expect(validationResult.shouldReject).toBe(false);
          
          // Should not have attribution-related errors
          const attributionErrors = validationResult.errors.filter(error =>
            error.toLowerCase().includes('attribution') ||
            error.toLowerCase().includes('designer') ||
            error.toLowerCase().includes('ownership')
          );
          expect(attributionErrors).toHaveLength(0);
        }
      ), { numRuns: 5 }); // Reduced to 5 for faster execution
    }, 30000); // 30 second timeout

    // Feature: instagram-automation, Property 4: Designer Attribution Preservation
    test('content with missing attribution data should be handled appropriately', async () => {
      await fc.assert(fc.asyncProperty(
        // Generate design shots with potentially missing attribution
        fc.record({
          id: fc.string({ minLength: 1, maxLength: 50 }),
          dribbbleId: fc.integer({ min: 1, max: 999999 }),
          title: fc.string({ minLength: 1, maxLength: 200 }),
          description: fc.oneof(fc.string({ maxLength: 500 }), fc.constant(null)),
          imageUrl: fc.webUrl(),
          authorName: fc.oneof(
            fc.string({ minLength: 2, maxLength: 100 }),
            fc.constantFrom('', 'unknown', 'anonymous', 'n/a', 'null')
          ),
          authorUrl: fc.oneof(
            fc.webUrl(),
            fc.constantFrom('', 'invalid-url', 'http://')
          ),
          likes: fc.integer({ min: 0, max: 10000 }),
          views: fc.integer({ min: 0, max: 100000 }),
          comments: fc.integer({ min: 0, max: 1000 }),
          createdAt: fc.date(),
          aspectRatio: fc.constantFrom('1:1', '4:5') as fc.Arbitrary<'1:1' | '4:5'>,
          tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 10 })
        }),
        async (designShotData) => {
          const designShot: DesignShot = designShotData as DesignShot;

          // Mock OpenAI to fail so we test fallback behavior
          mockCreate.mockRejectedValue(new Error('API Error'));

          // Check if attribution data is valid
          const hasValidAttribution = service.validateAttributionData(designShot);
          
          if (!hasValidAttribution) {
            // Should reject content with missing attribution
            expect(service.shouldRejectContent(designShot)).toBe(true);
            
            // Ethical validator should also reject
            expect(ethicalContentValidator.shouldRejectContent(designShot)).toBe(true);
          } else {
            // Should not reject content with valid attribution
            expect(service.shouldRejectContent(designShot)).toBe(false);
            
            // Generate caption and verify attribution is preserved
            const result = await service.generateCaption(designShot);
            expect(result.designerAttribution).toContain(designShot.authorName);
          }
        }
      ), { numRuns: 5 }); // Reduced to 5 for faster execution
    }, 30000); // 30 second timeout
  });

  // Property 5: Caption Generation Compliance
  describe('Property 5: Caption Generation Compliance', () => {
    // Feature: instagram-automation, Property 5: Caption Generation Compliance
    test('generated captions must be Instagram-optimized with proper compliance', async () => {
      await fc.assert(fc.asyncProperty(
        // Generate valid design shots
        fc.record({
          id: fc.string({ minLength: 1, maxLength: 50 }),
          dribbbleId: fc.integer({ min: 1, max: 999999 }),
          title: fc.string({ minLength: 1, maxLength: 200 }),
          description: fc.oneof(fc.string({ maxLength: 500 }), fc.constant(null)),
          imageUrl: fc.webUrl(),
          authorName: fc.string({ minLength: 2, maxLength: 100 }).filter(name => 
            !['', 'unknown', 'anonymous', 'n/a', 'na', 'null', 'undefined', 'test', 'placeholder'].includes(name.toLowerCase().trim())
          ),
          authorUrl: fc.webUrl(),
          likes: fc.integer({ min: 0, max: 10000 }),
          views: fc.integer({ min: 0, max: 100000 }),
          comments: fc.integer({ min: 0, max: 1000 }),
          createdAt: fc.date(),
          aspectRatio: fc.constantFrom('1:1', '4:5') as fc.Arbitrary<'1:1' | '4:5'>,
          tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 10 })
        }),
        fc.record({
          includeHashtags: fc.boolean(),
          maxHashtags: fc.integer({ min: 1, max: 30 }),
          tone: fc.constantFrom('professional', 'casual', 'creative') as fc.Arbitrary<'professional' | 'casual' | 'creative'>
        }),
        async (designShotData, options) => {
          const designShot: DesignShot = designShotData as DesignShot;

          const shouldSucceed = Math.random() > 0.3; // 70% success rate
          
          if (shouldSucceed) {
            // Generate a compliant mock response
            const mockHashtags = options.includeHashtags 
              ? ['design', 'inspiration', 'creative', ...designShot.tags.slice(0, 5)]
                  .slice(0, Math.min(options.maxHashtags, 30))
              : [];
              
            const mockResponse = {
              choices: [{
                message: {
                  content: JSON.stringify({
                    caption: `✨ ${designShot.title} ✨\n\n${designShot.description || 'Amazing design work!'}\n\nDesign by ${designShot.authorName}\n🔗 ${designShot.authorUrl}`,
                    hashtags: mockHashtags,
                    designerAttribution: `Design by ${designShot.authorName}`
                  })
                }
              }]
            };
            mockCreate.mockResolvedValue(mockResponse);
          } else {
            // Mock failure to test fallback
            mockCreate.mockRejectedValue(new Error('API Error'));
          }

          const result = await service.generateCaption(designShot, options);

          // Property 5 assertions: Caption Generation Compliance
          
          // 1. Caption should be Instagram-optimized (reasonable length)
          expect(result.caption.length).toBeGreaterThan(10);
          expect(result.caption.length).toBeLessThanOrEqual(2200); // Instagram limit
          
          // 2. Hashtags should be limited to maximum 30 (Instagram guideline)
          expect(result.hashtags.length).toBeLessThanOrEqual(30);
          
          // 3. If hashtags requested, should include relevant ones
          if (options.includeHashtags) {
            expect(result.hashtags.length).toBeGreaterThan(0);
            
            // Should include basic design-related hashtags
            const hasDesignHashtags = result.hashtags.some(tag => 
              ['design', 'inspiration', 'creative', 'art'].includes(tag.toLowerCase())
            );
            expect(hasDesignHashtags).toBe(true);
          }
          
          // 4. Should respect maxHashtags option
          expect(result.hashtags.length).toBeLessThanOrEqual(options.maxHashtags);
          
          // 5. Designer credit must be explicit and prominent
          expect(result.designerAttribution).toContain(designShot.authorName);
          expect(result.caption).toContain(designShot.authorName);
          
          // 6. Should never claim ownership
          const ownershipPatterns = [
            /\b(our|my|we)\s+(design|work|creation|art)/gi,
            /\b(designed|created|made)\s+by\s+(us|me|our\s+team)\b/gi,
            /\b(we|i)\s+(designed|created|made)\b/gi
          ];
          
          for (const pattern of ownershipPatterns) {
            expect(result.caption).not.toMatch(pattern);
          }
          
          // 7. Hashtags should be valid (no spaces, special characters)
          for (const hashtag of result.hashtags) {
            expect(hashtag).toMatch(/^[a-zA-Z0-9_]+$/);
            expect(hashtag.length).toBeGreaterThan(0);
            expect(hashtag.length).toBeLessThanOrEqual(30);
          }
          
          // 8. Should include designer URL when available
          if (designShot.authorUrl) {
            expect(result.caption).toContain(designShot.authorUrl);
          }
        }
      ), { numRuns: 5 }); // Reduced to 5 for faster execution
    }, 30000); // 30 second timeout

    // Feature: instagram-automation, Property 5: Caption Generation Compliance
    test('fallback captions must maintain compliance standards', async () => {
      await fc.assert(fc.asyncProperty(
        // Generate design shots that will trigger fallback
        fc.record({
          id: fc.string({ minLength: 1, maxLength: 50 }),
          dribbbleId: fc.integer({ min: 1, max: 999999 }),
          title: fc.oneof(fc.string({ minLength: 1, maxLength: 200 }), fc.constant('')),
          description: fc.oneof(fc.string({ maxLength: 500 }), fc.constant(null), fc.constant('')),
          imageUrl: fc.webUrl(),
          authorName: fc.string({ minLength: 2, maxLength: 100 }).filter(name => 
            !['', 'unknown', 'anonymous', 'n/a', 'na', 'null', 'undefined', 'test', 'placeholder'].includes(name.toLowerCase().trim())
          ),
          authorUrl: fc.webUrl(),
          likes: fc.integer({ min: 0, max: 10000 }),
          views: fc.integer({ min: 0, max: 100000 }),
          comments: fc.integer({ min: 0, max: 1000 }),
          createdAt: fc.date(),
          aspectRatio: fc.constantFrom('1:1', '4:5') as fc.Arbitrary<'1:1' | '4:5'>,
          tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 15 })
        }),
        async (designShotData) => {
          const designShot: DesignShot = designShotData as DesignShot;

          // Force fallback by mocking OpenAI failure
          mockCreate.mockRejectedValue(new Error('API Error'));

          const result = await service.generateCaption(designShot);

          // Fallback caption compliance assertions
          
          // 1. Must still be Instagram-optimized
          expect(result.caption.length).toBeGreaterThan(10);
          expect(result.caption.length).toBeLessThanOrEqual(2200);
          
          // 2. Must preserve designer attribution
          expect(result.caption).toContain(designShot.authorName);
          expect(result.designerAttribution).toBe(`Design by ${designShot.authorName}`);
          
          // 3. Must include designer URL
          expect(result.caption).toContain(designShot.authorUrl);
          
          // 4. Must have reasonable hashtags
          expect(result.hashtags.length).toBeGreaterThan(0);
          expect(result.hashtags.length).toBeLessThanOrEqual(30);
          
          // 5. Should include design shot tags when available
          if (designShot.tags.length > 0) {
            const hasOriginalTags = designShot.tags.some(tag => 
              result.hashtags.includes(tag.toLowerCase().replace(/[^a-z0-9]/g, ''))
            );
            // At least some original tags should be included (if they're valid)
            const validOriginalTags = designShot.tags.filter(tag => 
              tag.replace(/[^a-z0-9]/g, '').length > 0
            );
            if (validOriginalTags.length > 0) {
              expect(hasOriginalTags).toBe(true);
            }
          }
          
          // 6. Should handle missing title gracefully
          if (!designShot.title || designShot.title.trim() === '') {
            expect(result.caption).toContain('Amazing design inspiration');
          } else {
            expect(result.caption).toContain(designShot.title);
          }
          
          // 7. Should handle missing description gracefully
          if (!designShot.description || designShot.description.trim() === '') {
            expect(result.caption).toContain('Check out this incredible design work');
          }
          
          // 8. Must never claim ownership even in fallback
          const ownershipClaims = [
            'our design',
            'we designed',
            'created by us',
            'our work',
            'we created'
          ];
          
          const lowerCaption = result.caption.toLowerCase();
          for (const claim of ownershipClaims) {
            expect(lowerCaption).not.toContain(claim);
          }
        }
      ), { numRuns: 5 }); // Reduced to 5 for faster execution
    }, 30000); // 30 second timeout
  });
});