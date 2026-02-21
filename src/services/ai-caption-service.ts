import OpenAI from 'openai';
import { config } from '../config';
import { logger } from '../utils/logger';
import { DesignShot } from '../types';
import { ExternalApiError } from '../types';

export interface CaptionGenerationResult {
  caption: string;
  hashtags: string[];
  designerAttribution: string;
}

export interface CaptionGenerationOptions {
  includeHashtags?: boolean;
  maxHashtags?: number;
  tone?: 'professional' | 'casual' | 'creative';
}

export class AiCaptionService {
  private deepseek: OpenAI;
  private readonly maxRetries = 3;
  private readonly retryDelay = 1000; // 1 second base delay

  constructor() {
    if (!config.apis.deepseek.apiKey) {
      throw new Error('DeepSeek API key is required');
    }
    
    // DeepSeek uses OpenAI-compatible API
    this.deepseek = new OpenAI({
      apiKey: config.apis.deepseek.apiKey,
      baseURL: 'https://api.deepseek.com',
    });
  }

  /**
   * Generate Instagram-optimized caption with hashtags for a design shot
   */
  /**
     * Generate caption for a design shot
     * Uses original Dribbble description instead of AI to save credits
     */
    async generateCaption(
      designShot: DesignShot,
      options: CaptionGenerationOptions = {}
    ): Promise<CaptionGenerationResult> {
      const {
        includeHashtags = true,
        maxHashtags = 30,
        tone = 'creative'
      } = options;

      try {
        logger.info(`Creating caption from original description for design shot ${designShot.id}`, {
          designShotId: designShot.id,
          authorName: designShot.authorName,
          title: designShot.title
        });

        // Validate designer attribution is present
        if (!designShot.authorName || !designShot.authorUrl) {
          logger.warn(`Designer attribution incomplete for design shot ${designShot.id}`, {
            designShotId: designShot.id,
            hasAuthorName: !!designShot.authorName,
            hasAuthorUrl: !!designShot.authorUrl
          });
          return this.generateFallbackCaption(designShot, options);
        }

        // Use original description instead of AI generation
        const description = designShot.description || designShot.title;
        const designerAttribution = `Design by ${designShot.authorName}`;

        // Format caption with proper attribution
        const caption = `✨ ${designShot.title} ✨

  ${description}

  ${designerAttribution}
  🔗 ${designShot.authorUrl}

  #design #inspiration #creative`;

        // Generate hashtags from tags
        const hashtags = includeHashtags 
          ? this.generateHashtagsFromTags(designShot.tags, maxHashtags)
          : [];

        const result: CaptionGenerationResult = {
          caption,
          hashtags,
          designerAttribution
        };

        logger.info(`Successfully created caption from original description for design shot ${designShot.id}`, {
          designShotId: designShot.id,
          captionLength: result.caption.length,
          hashtagCount: result.hashtags.length
        });

        return result;
      } catch (error) {
        logger.error(`Failed to create caption for design shot ${designShot.id}`, {
          designShotId: designShot.id,
          error: error instanceof Error ? error.message : 'Unknown error'
        });

        return this.generateFallbackCaption(designShot, options);
      }
    }

  /**
   * Generate fallback caption when AI service fails
   */
  private generateFallbackCaption(
    designShot: DesignShot,
    options: CaptionGenerationOptions
  ): CaptionGenerationResult {
    logger.info(`Using fallback caption for design shot ${designShot.id}`);

    const designerAttribution = `Design by ${designShot.authorName}`;
    
    const caption = `✨ ${designShot.title || 'Amazing design inspiration'} ✨

${designShot.description || 'Check out this incredible design work that caught our attention!'}

${designerAttribution}
🔗 ${designShot.authorUrl}

#design #inspiration #creative`;

    const hashtags = this.generateFallbackHashtags(designShot, options.maxHashtags || 30);

    return {
      caption,
      hashtags,
      designerAttribution
    };
  }

  /**
   * Build the prompt for DeepSeek caption generation
   */
  private buildCaptionPrompt(
    designShot: DesignShot,
    options: { includeHashtags: boolean; maxHashtags: number; tone: string }
  ): string {
    const { includeHashtags, maxHashtags, tone } = options;

    return `You are an expert Instagram content creator specializing in design inspiration posts. 

Create an engaging Instagram caption for this design shot:

Title: ${designShot.title}
Description: ${designShot.description || 'No description provided'}
Designer: ${designShot.authorName}
Designer URL: ${designShot.authorUrl}
Tags: ${designShot.tags.join(', ')}
Engagement: ${designShot.likes} likes, ${designShot.views} views, ${designShot.comments} comments

CRITICAL REQUIREMENTS:
1. ALWAYS include proper designer attribution: "Design by [Designer Name]" 
2. ALWAYS include the designer's profile URL
3. NEVER claim ownership of the design work
4. Use ${tone} tone
5. Optimize for Instagram engagement
6. Keep caption under 2200 characters
${includeHashtags ? `7. Include relevant hashtags (maximum ${maxHashtags})` : '7. Do NOT include hashtags in the caption'}

Format your response as JSON:
{
  "caption": "Your Instagram caption here with designer attribution",
  "hashtags": ${includeHashtags ? '["hashtag1", "hashtag2", ...]' : '[]'},
  "designerAttribution": "Design by [Designer Name]"
}

Remember: The designer attribution is MANDATORY and must be prominently displayed in the caption.`;
  }

  /**
   * Call DeepSeek API with retry logic
   */
  private async callDeepSeek(prompt: string): Promise<string> {
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const completion = await this.deepseek.chat.completions.create({
          model: config.apis.deepseek.model,
          messages: [
            {
              role: 'user',
              content: prompt
            }
          ],
          max_tokens: config.apis.deepseek.maxTokens,
          temperature: config.apis.deepseek.temperature,
        });

        const content = completion.choices[0]?.message?.content;
        if (!content) {
          throw new Error('No content received from DeepSeek');
        }

        return content;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error('Unknown DeepSeek error');
        
        if (attempt < this.maxRetries) {
          const delay = this.retryDelay * Math.pow(2, attempt - 1);
          logger.warn(`DeepSeek API call failed, retrying in ${delay}ms`, {
            attempt,
            error: lastError.message
          });
          await this.sleep(delay);
        }
      }
    }

    throw new ExternalApiError('DeepSeek', lastError?.message || 'Failed after all retries', lastError || undefined);
  }

  /**
   * Parse the DeepSeek response and extract caption data
   */
  private parseCaptionResponse(response: string, designShot: DesignShot): CaptionGenerationResult {
    try {
      // Clean up the response - remove any markdown formatting
      let cleanResponse = response.trim();
      
      // Remove markdown code blocks if present
      if (cleanResponse.startsWith('```json')) {
        cleanResponse = cleanResponse.replace(/```json\n?/, '').replace(/\n?```$/, '');
      } else if (cleanResponse.startsWith('```')) {
        cleanResponse = cleanResponse.replace(/```\n?/, '').replace(/\n?```$/, '');
      }
      
      // Try to parse as JSON
      const parsed = JSON.parse(cleanResponse);
      
      if (parsed.caption && parsed.hashtags && parsed.designerAttribution) {
        return {
          caption: parsed.caption,
          hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags.slice(0, 30) : [],
          designerAttribution: parsed.designerAttribution
        };
      }
    } catch (error) {
      // If JSON parsing fails, try to extract content manually
      logger.warn('Failed to parse DeepSeek response as JSON, attempting manual extraction', {
        designShotId: designShot.id,
        response: response.substring(0, 200) + '...'
      });
    }

    // Fallback: extract content manually or use fallback
    throw new Error('Could not parse DeepSeek response');
  }

  /**
   * Validate that designer attribution is properly preserved
   */
  private validateDesignerAttribution(result: CaptionGenerationResult, designShot: DesignShot): void {
    const { caption, designerAttribution } = result;
    
    // Check that designer name is mentioned
    if (!caption.includes(designShot.authorName) && !designerAttribution.includes(designShot.authorName)) {
      throw new Error('Designer attribution missing from generated content');
    }

    // Check that no ownership is claimed
    const ownershipClaims = [
      'our design',
      'we designed',
      'created by us',
      'our work',
      'we created'
    ];

    const lowerCaption = caption.toLowerCase();
    for (const claim of ownershipClaims) {
      if (lowerCaption.includes(claim)) {
        throw new Error(`Generated caption contains ownership claim: "${claim}"`);
      }
    }

    // Ensure designer attribution is present
    if (!designerAttribution || !designerAttribution.includes(designShot.authorName)) {
      throw new Error('Designer attribution field is missing or incomplete');
    }
  }

  /**
   * Generate fallback hashtags based on design shot data
   */
  private generateFallbackHashtags(designShot: DesignShot, maxHashtags: number): string[] {
    const baseHashtags = [
      'design',
      'inspiration',
      'creative',
      'art',
      'designer',
      'dribbble',
      'ui',
      'ux',
      'graphic',
      'visual'
    ];

    // Add tags from the design shot
    const shotTags = designShot.tags
      .filter(tag => tag.length > 0)
      .map(tag => tag.toLowerCase().replace(/[^a-z0-9]/g, ''))
      .filter(tag => tag.length > 0);

    // Combine and deduplicate
    const allHashtags = [...new Set([...baseHashtags, ...shotTags])];
    
    return allHashtags.slice(0, Math.min(maxHashtags, 30));
  }

  /**
   * Generate hashtags from Dribbble tags
   */
  private generateHashtagsFromTags(tags: string[], maxHashtags: number = 30): string[] {
    const hashtags: string[] = [];

    // Convert tags to hashtags
    for (const tag of tags) {
      if (hashtags.length >= maxHashtags) break;

      // Clean and format tag as hashtag
      const cleanTag = tag
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, '')
        .trim();

      if (cleanTag && cleanTag.length > 2) {
        hashtags.push(cleanTag);
      }
    }

    // Add some generic design hashtags if we don't have enough
    const genericHashtags = [
      'design',
      'creative',
      'inspiration',
      'art',
      'graphicdesign',
      'designer',
      'dribbble',
      'ui',
      'ux',
      'visual'
    ];

    for (const tag of genericHashtags) {
      if (hashtags.length >= maxHashtags) break;
      if (!hashtags.includes(tag)) {
        hashtags.push(tag);
      }
    }

    return hashtags.slice(0, maxHashtags);
  }

  /**
   * Sleep utility for retry delays
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Validate that a design shot has required attribution data
   */
  validateAttributionData(designShot: DesignShot): boolean {
    return !!(designShot.authorName && designShot.authorUrl);
  }

  /**
   * Check if content should be rejected due to missing attribution
   */
  shouldRejectContent(designShot: DesignShot): boolean {
    return !this.validateAttributionData(designShot);
  }
}

export const aiCaptionService = new AiCaptionService();