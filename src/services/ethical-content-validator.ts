import { logger } from '../utils/logger';
import { DesignShot, PostItem, ValidationError } from '../types';

export interface AttributionValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ContentValidationResult {
  isValid: boolean;
  shouldReject: boolean;
  errors: string[];
  warnings: string[];
}

export class EthicalContentValidator {
  
  /**
   * Validate that a design shot has complete attribution data
   */
  validateDesignShotAttribution(designShot: DesignShot): AttributionValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Check for required attribution fields
    if (!designShot.authorName || designShot.authorName.trim().length === 0) {
      errors.push('Designer name is missing or empty');
    }

    if (!designShot.authorUrl || designShot.authorUrl.trim().length === 0) {
      errors.push('Designer profile URL is missing or empty');
    }

    // Validate URL format
    if (designShot.authorUrl) {
      try {
        new URL(designShot.authorUrl);
      } catch {
        errors.push('Designer profile URL is not a valid URL');
      }
    }

    // Check for suspicious or placeholder values
    const suspiciousNames = [
      'unknown',
      'anonymous',
      'n/a',
      'na',
      'null',
      'undefined',
      'test',
      'placeholder'
    ];

    if (designShot.authorName && suspiciousNames.includes(designShot.authorName.toLowerCase().trim())) {
      errors.push(`Designer name appears to be a placeholder: "${designShot.authorName}"`);
    }

    // Check for minimum name length (avoid single characters or very short names)
    if (designShot.authorName && designShot.authorName.trim().length < 2) {
      warnings.push('Designer name is very short, may not be a real name');
    }

    const isValid = errors.length === 0;

    if (!isValid) {
      logger.warn(`Attribution validation failed for design shot ${designShot.id}`, {
        designShotId: designShot.id,
        errors,
        warnings
      });
    }

    return {
      isValid,
      errors,
      warnings
    };
  }

  /**
   * Validate that generated content preserves attribution and doesn't claim ownership
   */
  validateGeneratedContent(
    designShot: DesignShot,
    caption: string,
    hashtags: string[]
  ): ContentValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // First validate the original design shot attribution
    const attributionResult = this.validateDesignShotAttribution(designShot);
    errors.push(...attributionResult.errors);
    warnings.push(...attributionResult.warnings);

    // Check that designer name is mentioned in the caption
    if (!caption.toLowerCase().includes(designShot.authorName.toLowerCase())) {
      errors.push('Designer name not found in generated caption');
    }

    // Check for ownership claims in caption
    const ownershipClaims = this.detectOwnershipClaims(caption);
    if (ownershipClaims.length > 0) {
      errors.push(`Caption contains ownership claims: ${ownershipClaims.join(', ')}`);
    }

    // Check for attribution removal attempts
    const attributionRemovalAttempts = this.detectAttributionRemoval(caption, designShot);
    if (attributionRemovalAttempts.length > 0) {
      errors.push(`Caption attempts to remove attribution: ${attributionRemovalAttempts.join(', ')}`);
    }

    // Validate hashtags don't claim ownership
    const hashtagOwnershipClaims = this.detectHashtagOwnershipClaims(hashtags);
    if (hashtagOwnershipClaims.length > 0) {
      warnings.push(`Hashtags may imply ownership: ${hashtagOwnershipClaims.join(', ')}`);
    }

    // Check for proper attribution format
    if (!this.hasProperAttributionFormat(caption, designShot)) {
      warnings.push('Caption may not have proper attribution format');
    }

    const isValid = errors.length === 0;
    const shouldReject = !isValid || attributionResult.errors.length > 0;

    if (shouldReject) {
      logger.error(`Content validation failed for design shot ${designShot.id}`, {
        designShotId: designShot.id,
        errors,
        warnings,
        shouldReject
      });
    } else if (warnings.length > 0) {
      logger.warn(`Content validation passed with warnings for design shot ${designShot.id}`, {
        designShotId: designShot.id,
        warnings
      });
    }

    return {
      isValid,
      shouldReject,
      errors,
      warnings
    };
  }

  /**
   * Validate a complete post item for ethical compliance
   */
  validatePostItem(postItem: PostItem, designShot: DesignShot): ContentValidationResult {
    return this.validateGeneratedContent(designShot, postItem.caption, postItem.hashtags);
  }

  /**
   * Detect ownership claims in text content
   */
  private detectOwnershipClaims(text: string): string[] {
    const ownershipPatterns = [
      /(^|\s)(our|my|we)\s+(amazing\s+)?(design|work|creation|art|project)/gi,
      /\b(designed|created|made)\s+by\s+(us|me|our\s+team)\b/gi,
      /\b(we|i)\s+(designed|created|made)\b/gi,
      /\b(this\s+is\s+)?(our|my)\s+(latest|new|original)\b/gi,
      /\bproud\s+to\s+(present|share)\s+(our|my)\b/gi,
      /\b(our|my)\s+(portfolio|showcase)\b/gi
    ];

    const claims: string[] = [];

    for (const pattern of ownershipPatterns) {
      const matches = text.match(pattern);
      if (matches) {
        claims.push(...matches);
      }
    }

    return claims;
  }

  /**
   * Detect attempts to remove or obscure attribution
   */
  private detectAttributionRemoval(text: string, designShot: DesignShot): string[] {
    const attempts: string[] = [];
    const lowerText = text.toLowerCase();
    const authorNameLower = designShot.authorName.toLowerCase();

    // Check for attribution disclaimers that might minimize credit
    const minimizingPatterns = [
      /\binspired\s+by\b/gi,
      /\bbased\s+on\b/gi,
      /\bsimilar\s+to\b/gi,
      /\bin\s+the\s+style\s+of\b/gi
    ];

    for (const pattern of minimizingPatterns) {
      if (pattern.test(text) && lowerText.includes(authorNameLower)) {
        const matches = text.match(pattern);
        if (matches) {
          attempts.push(...matches);
        }
      }
    }

    return attempts;
  }

  /**
   * Detect hashtags that might imply ownership
   */
  private detectHashtagOwnershipClaims(hashtags: string[]): string[] {
    const ownershipHashtags = [
      'mywork',
      'mydesign',
      'mycreation',
      'myart',
      'ourwork',
      'ourdesign',
      'ourcreation',
      'portfolio',
      'myportfolio',
      'originalwork',
      'originaldesign'
    ];

    return hashtags.filter(hashtag => 
      ownershipHashtags.includes(hashtag.toLowerCase().replace('#', ''))
    );
  }

  /**
   * Check if caption has proper attribution format
   */
  private hasProperAttributionFormat(caption: string, designShot: DesignShot): boolean {
    const attributionPatterns = [
      new RegExp(`design\\s+by\\s+${designShot.authorName}`, 'i'),
      new RegExp(`created\\s+by\\s+${designShot.authorName}`, 'i'),
      new RegExp(`by\\s+${designShot.authorName}`, 'i'),
      new RegExp(`${designShot.authorName}\\s+design`, 'i')
    ];

    return attributionPatterns.some(pattern => pattern.test(caption));
  }

  /**
   * Check if content should be rejected based on ethical guidelines
   */
  shouldRejectContent(designShot: DesignShot, caption?: string, hashtags?: string[]): boolean {
    // Always reject if attribution data is missing
    const attributionResult = this.validateDesignShotAttribution(designShot);
    if (!attributionResult.isValid) {
      return true;
    }

    // If we have generated content, validate it too
    if (caption && hashtags) {
      const contentResult = this.validateGeneratedContent(designShot, caption, hashtags);
      return contentResult.shouldReject;
    }

    return false;
  }

  /**
   * Create a rejection reason message for logging/display
   */
  createRejectionReason(validationResult: ContentValidationResult): string {
    const reasons = validationResult.errors;
    if (reasons.length === 0) {
      return 'Content rejected due to ethical guidelines violation';
    }

    return `Content rejected: ${reasons.join('; ')}`;
  }

  /**
   * Validate and throw error if content should be rejected
   */
  validateOrReject(designShot: DesignShot, caption?: string, hashtags?: string[]): void {
    if (caption && hashtags) {
      const result = this.validateGeneratedContent(designShot, caption, hashtags);
      if (result.shouldReject) {
        throw new ValidationError(this.createRejectionReason(result));
      }
    } else {
      const result = this.validateDesignShotAttribution(designShot);
      if (!result.isValid) {
        throw new ValidationError(`Attribution validation failed: ${result.errors.join('; ')}`);
      }
    }
  }
}

export const ethicalContentValidator = new EthicalContentValidator();