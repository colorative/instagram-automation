import { EthicalContentValidator } from '../services/ethical-content-validator';
import { DesignShot, ValidationError } from '../types';

describe('EthicalContentValidator', () => {
  let validator: EthicalContentValidator;
  let mockDesignShot: DesignShot;

  beforeEach(() => {
    validator = new EthicalContentValidator();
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

  describe('validateDesignShotAttribution', () => {
    it('should validate correct attribution data', () => {
      const result = validator.validateDesignShotAttribution(mockDesignShot);
      
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject missing author name', () => {
      mockDesignShot.authorName = '';
      const result = validator.validateDesignShotAttribution(mockDesignShot);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Designer name is missing or empty');
    });

    it('should reject missing author URL', () => {
      mockDesignShot.authorUrl = '';
      const result = validator.validateDesignShotAttribution(mockDesignShot);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Designer profile URL is missing or empty');
    });

    it('should reject invalid URL format', () => {
      mockDesignShot.authorUrl = 'not-a-valid-url';
      const result = validator.validateDesignShotAttribution(mockDesignShot);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Designer profile URL is not a valid URL');
    });

    it('should reject placeholder names', () => {
      mockDesignShot.authorName = 'unknown';
      const result = validator.validateDesignShotAttribution(mockDesignShot);
      
      expect(result.isValid).toBe(false);
      expect(result.errors).toContain('Designer name appears to be a placeholder: "unknown"');
    });

    it('should warn about very short names', () => {
      mockDesignShot.authorName = 'A';
      const result = validator.validateDesignShotAttribution(mockDesignShot);
      
      expect(result.warnings).toContain('Designer name is very short, may not be a real name');
    });
  });

  describe('validateGeneratedContent', () => {
    const validCaption = 'Amazing design work! Design by John Designer. Check it out: https://dribbble.com/johndesigner';
    const validHashtags = ['design', 'ui', 'inspiration'];

    it('should validate correct content', () => {
      const result = validator.validateGeneratedContent(mockDesignShot, validCaption, validHashtags);
      
      expect(result.isValid).toBe(true);
      expect(result.shouldReject).toBe(false);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject content missing designer name', () => {
      const caption = 'Amazing design work! Check it out!';
      const result = validator.validateGeneratedContent(mockDesignShot, caption, validHashtags);
      
      expect(result.isValid).toBe(false);
      expect(result.shouldReject).toBe(true);
      expect(result.errors).toContain('Designer name not found in generated caption');
    });

    it('should detect ownership claims', () => {
      const caption = 'Our design work is amazing! Design by John Designer.';
      const result = validator.validateGeneratedContent(mockDesignShot, caption, validHashtags);
      
      expect(result.isValid).toBe(false);
      expect(result.errors.some(error => error.includes('ownership claims'))).toBe(true);
    });

    it('should detect ownership claims in various forms', () => {
      const ownershipCaptions = [
        'We designed this amazing interface',
        'My latest creation is here',
        'Created by us for the community',
        'Proud to present our work',
        'This is our portfolio piece'
      ];

      ownershipCaptions.forEach(caption => {
        const fullCaption = `${caption}. Design by John Designer.`;
        const result = validator.validateGeneratedContent(mockDesignShot, fullCaption, validHashtags);
        
        expect(result.isValid).toBe(false);
        expect(result.errors.some(error => error.includes('ownership claims'))).toBe(true);
      });
    });

    it('should detect ownership hashtags', () => {
      const ownershipHashtags = ['mywork', 'mydesign', 'portfolio', 'originalwork'];
      const result = validator.validateGeneratedContent(mockDesignShot, validCaption, ownershipHashtags);
      
      expect(result.warnings.some(warning => warning.includes('may imply ownership'))).toBe(true);
    });

    it('should warn about improper attribution format', () => {
      const caption = 'Amazing design! John Designer made this.';
      const result = validator.validateGeneratedContent(mockDesignShot, caption, validHashtags);
      
      expect(result.warnings.some(warning => warning.includes('proper attribution format'))).toBe(true);
    });
  });

  describe('shouldRejectContent', () => {
    it('should reject content with missing attribution', () => {
      mockDesignShot.authorName = '';
      const result = validator.shouldRejectContent(mockDesignShot);
      
      expect(result).toBe(true);
    });

    it('should reject content with ownership claims', () => {
      const caption = 'Our amazing design work! Design by John Designer.';
      const hashtags = ['design', 'ui'];
      const result = validator.shouldRejectContent(mockDesignShot, caption, hashtags);
      
      expect(result).toBe(true);
    });

    it('should not reject valid content', () => {
      const caption = 'Amazing design work! Design by John Designer.';
      const hashtags = ['design', 'ui'];
      const result = validator.shouldRejectContent(mockDesignShot, caption, hashtags);
      
      expect(result).toBe(false);
    });
  });

  describe('validateOrReject', () => {
    it('should not throw for valid content', () => {
      const caption = 'Amazing design work! Design by John Designer.';
      const hashtags = ['design', 'ui'];
      
      expect(() => {
        validator.validateOrReject(mockDesignShot, caption, hashtags);
      }).not.toThrow();
    });

    it('should throw ValidationError for invalid content', () => {
      mockDesignShot.authorName = '';
      
      expect(() => {
        validator.validateOrReject(mockDesignShot);
      }).toThrow('Attribution validation failed');
    });

    it('should throw ValidationError for ownership claims', () => {
      const caption = 'Our design work! Design by John Designer.';
      const hashtags = ['design', 'ui'];
      
      expect(() => {
        validator.validateOrReject(mockDesignShot, caption, hashtags);
      }).toThrow('Content rejected');
    });
  });

  describe('createRejectionReason', () => {
    it('should create meaningful rejection reason', () => {
      const validationResult = {
        isValid: false,
        shouldReject: true,
        errors: ['Designer name not found', 'Contains ownership claims'],
        warnings: []
      };
      
      const reason = validator.createRejectionReason(validationResult);
      
      expect(reason).toContain('Designer name not found');
      expect(reason).toContain('Contains ownership claims');
    });

    it('should provide default message for empty errors', () => {
      const validationResult = {
        isValid: false,
        shouldReject: true,
        errors: [],
        warnings: []
      };
      
      const reason = validator.createRejectionReason(validationResult);
      
      expect(reason).toBe('Content rejected due to ethical guidelines violation');
    });
  });
});