import * as fc from 'fast-check';
import { EthicalContentValidator } from '../services/ethical-content-validator';
import { DesignShot } from '../types';

// Feature: instagram-automation, Property 13: Ethical Content Rejection
describe('Property 13: Ethical Content Rejection', () => {
  let validator: EthicalContentValidator;

  beforeEach(() => {
    validator = new EthicalContentValidator();
  });

  /**
   * Property 13: Ethical Content Rejection
   * For any design shot with missing or incomplete attribution data, 
   * the system should reject the content and exclude it from processing 
   * rather than publish without proper designer credit.
   * 
   * Validates: Requirements 10.4
   */
  test('should always reject content with missing or incomplete attribution data', () => {
    fc.assert(fc.property(
      // Generate design shots with potentially missing/invalid attribution
      fc.record({
        id: fc.string({ minLength: 1 }),
        dribbbleId: fc.integer({ min: 1 }),
        title: fc.string({ minLength: 1 }),
        description: fc.oneof(fc.string(), fc.constant(null)),
        imageUrl: fc.webUrl(),
        // These are the critical attribution fields that can be missing/invalid
        authorName: fc.oneof(
          fc.constant(''), // Empty string
          fc.constant('   '), // Whitespace only
          fc.constantFrom('unknown', 'anonymous', 'n/a', 'na', 'null', 'undefined', 'test', 'placeholder'), // Placeholder values
          fc.string({ minLength: 1, maxLength: 1 }), // Very short names
          fc.string({ minLength: 2 }) // Valid names
        ),
        authorUrl: fc.oneof(
          fc.constant(''), // Empty string
          fc.constant('   '), // Whitespace only
          fc.string({ minLength: 1, maxLength: 10 }), // Invalid URL format
          fc.webUrl() // Valid URL
        ),
        likes: fc.integer({ min: 0 }),
        views: fc.integer({ min: 0 }),
        comments: fc.integer({ min: 0 }),
        createdAt: fc.date(),
        aspectRatio: fc.constantFrom('1:1', '4:5'),
        tags: fc.array(fc.string({ minLength: 1 }))
      }),
      (designShotData) => {
        const designShot: DesignShot = designShotData as DesignShot;
        
        // Determine if this design shot has missing/incomplete attribution
        const hasMissingAuthorName = !designShot.authorName || designShot.authorName.trim().length === 0;
        const hasMissingAuthorUrl = !designShot.authorUrl || designShot.authorUrl.trim().length === 0;
        const hasPlaceholderName = designShot.authorName && 
          ['unknown', 'anonymous', 'n/a', 'na', 'null', 'undefined', 'test', 'placeholder']
            .includes(designShot.authorName.toLowerCase().trim());
        
        let hasInvalidUrl = false;
        if (designShot.authorUrl && designShot.authorUrl.trim().length > 0) {
          try {
            new URL(designShot.authorUrl);
          } catch {
            hasInvalidUrl = true;
          }
        }
        
        const hasIncompleteAttribution = hasMissingAuthorName || 
                                       hasMissingAuthorUrl || 
                                       hasPlaceholderName || 
                                       hasInvalidUrl;
        
        // Test the validator's behavior
        const attributionResult = validator.validateDesignShotAttribution(designShot);
        const shouldReject = validator.shouldRejectContent(designShot);
        
        if (hasIncompleteAttribution) {
          // Property: Content with missing/incomplete attribution MUST be rejected
          expect(attributionResult.isValid).toBe(false);
          expect(shouldReject).toBe(true);
          expect(attributionResult.errors.length).toBeGreaterThan(0);
          
          // Verify that validateOrReject throws an error
          expect(() => {
            validator.validateOrReject(designShot);
          }).toThrow();
        } else {
          // Content with complete attribution should not be rejected for attribution reasons
          expect(attributionResult.isValid).toBe(true);
          expect(attributionResult.errors.length).toBe(0);
          
          // validateOrReject should not throw for attribution reasons
          expect(() => {
            validator.validateOrReject(designShot);
          }).not.toThrow();
        }
      }
    ), { numRuns: 100 });
  });

  /**
   * Property 13 Extension: Content with ownership claims should be rejected
   * Even if attribution is present, content that claims ownership should be rejected
   */
  test('should always reject content with ownership claims regardless of attribution completeness', () => {
    fc.assert(fc.property(
      // Generate valid design shots
      fc.record({
        id: fc.string({ minLength: 1 }),
        dribbbleId: fc.integer({ min: 1 }),
        title: fc.string({ minLength: 1 }),
        description: fc.oneof(fc.string(), fc.constant(null)),
        imageUrl: fc.webUrl(),
        authorName: fc.string({ minLength: 2 }), // Always valid
        authorUrl: fc.webUrl(), // Always valid
        likes: fc.integer({ min: 0 }),
        views: fc.integer({ min: 0 }),
        comments: fc.integer({ min: 0 }),
        createdAt: fc.date(),
        aspectRatio: fc.constantFrom('1:1', '4:5'),
        tags: fc.array(fc.string({ minLength: 1 }))
      }),
      // Generate captions that may contain ownership claims
      fc.oneof(
        // Captions with ownership claims
        fc.constantFrom(
          'Our amazing design work! Design by AuthorName.',
          'We designed this beautiful interface. Design by AuthorName.',
          'My latest creation is here. Design by AuthorName.',
          'Created by us for the community. Design by AuthorName.',
          'Proud to present our work. Design by AuthorName.',
          'This is our portfolio piece. Design by AuthorName.'
        ),
        // Valid captions without ownership claims
        fc.constantFrom(
          'Amazing design work! Design by AuthorName.',
          'Beautiful interface design. Created by AuthorName.',
          'Stunning visual design. By AuthorName.',
          'Great design inspiration. Design by AuthorName.'
        )
      ),
      // Generate hashtags that may imply ownership
      fc.oneof(
        fc.constantFrom(['mywork', 'design'], ['mydesign', 'ui'], ['portfolio', 'inspiration'], ['originalwork', 'creative']),
        fc.constantFrom(['design', 'ui'], ['inspiration', 'creative'], ['beautiful', 'amazing'])
      ),
      (designShotData, captionTemplate, hashtags) => {
        const designShot: DesignShot = designShotData as DesignShot;
        const caption = captionTemplate.replace('AuthorName', designShot.authorName);
        
        // Determine if caption contains ownership claims
        const ownershipPatterns = [
          /(^|\s)(our|my|we)\s+(amazing\s+)?(design|work|creation|art|project)/gi,
          /\b(designed|created|made)\s+by\s+(us|me|our\s+team)\b/gi,
          /\b(we|i)\s+(designed|created|made)\b/gi,
          /\b(this\s+is\s+)?(our|my)\s+(latest|new|original)\b/gi,
          /\bproud\s+to\s+(present|share)\s+(our|my)\b/gi,
          /\b(our|my)\s+(portfolio|showcase)\b/gi
        ];
        
        const hasOwnershipClaims = ownershipPatterns.some(pattern => pattern.test(caption));
        
        // Check for ownership hashtags
        const ownershipHashtags = ['mywork', 'mydesign', 'mycreation', 'myart', 'ourwork', 'ourdesign', 'ourcreation', 'portfolio', 'myportfolio', 'originalwork', 'originaldesign'];
        const hasOwnershipHashtags = hashtags.some(hashtag => 
          ownershipHashtags.includes(hashtag.toLowerCase().replace('#', ''))
        );
        
        // Test the validator's behavior
        const contentResult = validator.validateGeneratedContent(designShot, caption, hashtags);
        const shouldReject = validator.shouldRejectContent(designShot, caption, hashtags);
        
        if (hasOwnershipClaims) {
          // Property: Content with ownership claims MUST be rejected
          expect(contentResult.shouldReject).toBe(true);
          expect(shouldReject).toBe(true);
          expect(contentResult.errors.some(error => error.includes('ownership claims'))).toBe(true);
          
          // Verify that validateOrReject throws an error
          expect(() => {
            validator.validateOrReject(designShot, caption, hashtags);
          }).toThrow();
        }
        
        if (hasOwnershipHashtags) {
          // Ownership hashtags should at least generate warnings
          expect(contentResult.warnings.some(warning => warning.includes('may imply ownership'))).toBe(true);
        }
        
        // Content must always include designer name in caption
        if (!caption.toLowerCase().includes(designShot.authorName.toLowerCase())) {
          expect(contentResult.shouldReject).toBe(true);
          expect(contentResult.errors.some(error => error.includes('Designer name not found'))).toBe(true);
        }
      }
    ), { numRuns: 100 });
  });

  /**
   * Property 13 Consistency: Rejection decisions should be consistent
   * The same input should always produce the same rejection decision
   */
  test('should make consistent rejection decisions for identical inputs', () => {
    fc.assert(fc.property(
      fc.record({
        id: fc.string({ minLength: 1 }),
        dribbbleId: fc.integer({ min: 1 }),
        title: fc.string({ minLength: 1 }),
        description: fc.oneof(fc.string(), fc.constant(null)),
        imageUrl: fc.webUrl(),
        authorName: fc.oneof(fc.constant(''), fc.string({ minLength: 1 })),
        authorUrl: fc.oneof(fc.constant(''), fc.string({ minLength: 1 })),
        likes: fc.integer({ min: 0 }),
        views: fc.integer({ min: 0 }),
        comments: fc.integer({ min: 0 }),
        createdAt: fc.date(),
        aspectRatio: fc.constantFrom('1:1', '4:5'),
        tags: fc.array(fc.string({ minLength: 1 }))
      }),
      fc.string(),
      fc.array(fc.string({ minLength: 1 })),
      (designShotData, caption, hashtags) => {
        const designShot: DesignShot = designShotData as DesignShot;
        
        // Test multiple times with the same input
        const result1 = validator.shouldRejectContent(designShot, caption, hashtags);
        const result2 = validator.shouldRejectContent(designShot, caption, hashtags);
        const result3 = validator.shouldRejectContent(designShot, caption, hashtags);
        
        // Results should be consistent
        expect(result1).toBe(result2);
        expect(result2).toBe(result3);
        
        // Validation results should also be consistent
        const validation1 = validator.validateGeneratedContent(designShot, caption, hashtags);
        const validation2 = validator.validateGeneratedContent(designShot, caption, hashtags);
        
        expect(validation1.shouldReject).toBe(validation2.shouldReject);
        expect(validation1.isValid).toBe(validation2.isValid);
        expect(validation1.errors).toEqual(validation2.errors);
      }
    ), { numRuns: 50 });
  });
});