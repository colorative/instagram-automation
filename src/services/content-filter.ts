import { DribbbleApiResponse, DesignShot, FilterCriteria, ScoringWeights, EngagementMetrics } from '../types';
import { logger } from '../utils/logger';
import { config } from '../config';

export class ContentFilter {
  private readonly defaultWeights: ScoringWeights = {
    likes: 0.6,
    views: 0.3,
    comments: 0.1,
  };

  /**
   * Convert Dribbble API response to DesignShot
   */
  private convertToDesignShot(apiResponse: DribbbleApiResponse): DesignShot | null {
    try {
      // Determine aspect ratio from image dimensions if available
      // For now, we'll assume all images are suitable and default to 1:1
      // In a real implementation, you'd fetch image dimensions
      const aspectRatio: '1:1' | '4:5' = '1:1';

      return {
        id: `dribbble_${apiResponse.id}`,
        dribbbleId: apiResponse.id,
        title: apiResponse.title,
        description: apiResponse.description,
        imageUrl: apiResponse.images.hidpi || apiResponse.images.normal,
        authorName: apiResponse.user.name,
        authorUrl: apiResponse.user.html_url,
        likes: apiResponse.likes_count,
        views: apiResponse.views_count,
        comments: apiResponse.comments_count,
        createdAt: new Date(apiResponse.created_at),
        aspectRatio,
        tags: apiResponse.tags || [],
      };
    } catch (error) {
      logger.error('Failed to convert Dribbble API response to DesignShot:', {
        apiResponse,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Filter shots by creation date (within specified hours)
   */
  filterByDate(shots: DesignShot[], hours: number = 24): DesignShot[] {
    const cutoffTime = new Date(Date.now() - hours * 60 * 60 * 1000);
    
    const filtered = shots.filter(shot => shot.createdAt >= cutoffTime);
    
    logger.debug(`Date filtering: ${filtered.length}/${shots.length} shots within ${hours} hours`);
    return filtered;
  }

  /**
   * Filter shots by engagement threshold
   */
  filterByEngagement(shots: DesignShot[], threshold: number): DesignShot[] {
    const filtered = shots.filter(shot => shot.likes >= threshold);
    
    logger.debug(`Engagement filtering: ${filtered.length}/${shots.length} shots above ${threshold} likes`);
    return filtered;
  }

  /**
   * Filter shots by aspect ratio (Instagram-suitable ratios)
   */
  filterByAspectRatio(shots: DesignShot[], allowedRatios: ('1:1' | '4:5')[] = ['1:1', '4:5']): DesignShot[] {
    const filtered = shots.filter(shot => allowedRatios.includes(shot.aspectRatio));
    
    logger.debug(`Aspect ratio filtering: ${filtered.length}/${shots.length} shots with suitable ratios`);
    return filtered;
  }

  /**
   * Calculate engagement score for a design shot
   */
  calculateScore(shot: DesignShot, weights: ScoringWeights = this.defaultWeights): number {
    const score = (shot.likes * weights.likes) + 
                  (shot.views * weights.views) + 
                  (shot.comments * weights.comments);
    
    return Math.round(score * 100) / 100; // Round to 2 decimal places
  }

  /**
   * Calculate scores for multiple shots
   */
  calculateScores(shots: DesignShot[], weights: ScoringWeights = this.defaultWeights): Array<DesignShot & { score: number }> {
    return shots.map(shot => ({
      ...shot,
      score: this.calculateScore(shot, weights),
    }));
  }

  /**
   * Rank shots by score with tiebreaker (newer first)
   */
  rankByScore(shots: Array<DesignShot & { score: number }>): Array<DesignShot & { score: number }> {
    return shots.sort((a, b) => {
      // Primary sort: higher score first
      if (a.score !== b.score) {
        return b.score - a.score;
      }
      
      // Tiebreaker: newer creation date first
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
  }

  /**
   * Select top N shots from ranked list
   */
  selectTopShots<T extends DesignShot>(shots: T[], count: number): T[] {
    const selected = shots.slice(0, count);
    
    logger.info(`Selected top ${selected.length} shots from ${shots.length} candidates`);
    return selected;
  }

  /**
   * Apply all filters and ranking to raw Dribbble API responses
   */
  processApiResponses(
    apiResponses: DribbbleApiResponse[],
    criteria: FilterCriteria = {
      dateHours: 24,
      engagementThreshold: config.automation.likesThreshold,
      aspectRatios: ['1:1', '4:5'],
    },
    maxShots: number = config.automation.maxShotsPerDay
  ): Array<DesignShot & { score: number }> {
    logger.info(`Processing ${apiResponses.length} Dribbble API responses`);

    // Convert API responses to DesignShots
    const designShots = apiResponses
      .map(response => this.convertToDesignShot(response))
      .filter((shot): shot is DesignShot => shot !== null);

    logger.info(`Converted ${designShots.length} valid design shots`);

    if (designShots.length === 0) {
      logger.warn('No valid design shots to process');
      return [];
    }

    // Apply filters
    let filtered = this.filterByDate(designShots, criteria.dateHours);
    filtered = this.filterByEngagement(filtered, criteria.engagementThreshold);
    filtered = this.filterByAspectRatio(filtered, criteria.aspectRatios);

    if (filtered.length === 0) {
      logger.warn('No shots passed filtering criteria', { criteria });
      return [];
    }

    // Calculate scores and rank
    const scored = this.calculateScores(filtered);
    const ranked = this.rankByScore(scored);

    // Select top shots
    const selected = this.selectTopShots(ranked, maxShots);

    logger.info(`Final selection: ${selected.length} shots`, {
      originalCount: apiResponses.length,
      afterConversion: designShots.length,
      afterFiltering: filtered.length,
      finalSelection: selected.length,
    });

    return selected;
  }

  /**
   * Handle insufficient content gracefully
   */
  handleInsufficientContent(
    availableShots: Array<DesignShot & { score: number }>,
    requestedCount: number
  ): Array<DesignShot & { score: number }> {
    if (availableShots.length < requestedCount) {
      logger.warn(`Insufficient content: requested ${requestedCount}, available ${availableShots.length}`);
      
      if (availableShots.length === 0) {
        logger.error('No content available for processing');
      }
    }

    return availableShots;
  }
}

// Export singleton instance
export const contentFilter = new ContentFilter();