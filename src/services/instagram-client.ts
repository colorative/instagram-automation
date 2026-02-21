import { config } from '../config';
import { logger } from '../utils/logger';
import { ExternalApiError } from '../types';

interface RateLimiter {
  canMakeRequest(): boolean;
  recordRequest(): void;
  getResetTime(): Date;
}

class InstagramRateLimiter implements RateLimiter {
  private requests: number[] = [];
  private readonly maxRequestsPerHour: number;
  private readonly maxPostsPerDay: number;
  private dailyPosts: number[] = [];

  constructor(maxRequestsPerHour: number = 200, maxPostsPerDay: number = 50) {
    this.maxRequestsPerHour = maxRequestsPerHour;
    this.maxPostsPerDay = maxPostsPerDay;
  }

  canMakeRequest(): boolean {
    this.cleanupOldRequests();
    return this.requests.length < this.maxRequestsPerHour;
  }

  recordRequest(): void {
    this.requests.push(Date.now());
  }

  canMakePost(): boolean {
    this.cleanupOldPosts();
    return this.dailyPosts.length < this.maxPostsPerDay;
  }

  recordPost(): void {
    this.dailyPosts.push(Date.now());
  }

  getResetTime(): Date {
    const now = Date.now();
    const oneHourAgo = now - (60 * 60 * 1000);
    const oldestRequest = this.requests.find(timestamp => timestamp > oneHourAgo);
    return new Date((oldestRequest || now) + (60 * 60 * 1000));
  }

  private cleanupOldRequests(): void {
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    this.requests = this.requests.filter(timestamp => timestamp > oneHourAgo);
  }

  private cleanupOldPosts(): void {
    const oneDayAgo = Date.now() - (24 * 60 * 60 * 1000);
    this.dailyPosts = this.dailyPosts.filter(timestamp => timestamp > oneDayAgo);
  }
}

interface InstagramMediaResponse {
  id: string;
}

interface InstagramPublishResponse {
  id: string;
  permalink?: string;
}

interface InstagramErrorResponse {
  error: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
  };
}

export class InstagramClient {
  private readonly accessToken: string;
  private readonly businessAccountId: string;
  private readonly baseUrl = 'https://graph.facebook.com/v18.0';
  private readonly rateLimiter: InstagramRateLimiter;

  constructor() {
    if (!config.apis.instagram.accessToken || !config.apis.instagram.businessAccountId) {
      throw new Error('Instagram API credentials are required');
    }
    this.accessToken = config.apis.instagram.accessToken;
    this.businessAccountId = config.apis.instagram.businessAccountId;
    this.rateLimiter = new InstagramRateLimiter(
      config.apis.instagram.rateLimit,
      config.apis.instagram.maxPostsPerDay
    );

    if (!this.accessToken || !this.businessAccountId) {
      throw new Error('Instagram API credentials not configured');
    }
  }

  /**
   * Check if we can make a request within rate limits
   */
  canMakeRequest(): boolean {
    return this.rateLimiter.canMakeRequest();
  }

  /**
   * Check if we can make a post within daily limits
   */
  canMakePost(): boolean {
    return this.rateLimiter.canMakePost();
  }

  /**
   * Get the time when rate limit resets
   */
  getRateLimitResetTime(): Date {
    return this.rateLimiter.getResetTime();
  }

  /**
   * Make HTTP request with retry logic and exponential backoff
   */
  private async makeRequest<T>(
    endpoint: string,
    options: RequestInit = {},
    retryCount: number = 0
  ): Promise<T> {
    const maxRetries = 3;
    const baseDelay = 1000; // 1 second

    if (!this.rateLimiter.canMakeRequest()) {
      const resetTime = this.rateLimiter.getResetTime();
      throw new ExternalApiError(
        'Instagram',
        `Rate limit exceeded. Resets at ${resetTime.toISOString()}`
      );
    }

    try {
      this.rateLimiter.recordRequest();

      const url = `${this.baseUrl}${endpoint}`;
      const response = await fetch(url, {
        ...options,
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          ...options.headers,
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData: InstagramErrorResponse | null = null;
        
        try {
          errorData = JSON.parse(errorText);
        } catch {
          // Error response is not JSON
        }

        const errorMessage = errorData?.error?.message || errorText || 'Unknown error';
        
        // Handle rate limiting specifically
        if (response.status === 429 || errorData?.error?.code === 4) {
          throw new ExternalApiError(
            'Instagram',
            `Rate limit exceeded: ${errorMessage}`
          );
        }

        throw new ExternalApiError(
          'Instagram',
          `HTTP ${response.status}: ${errorMessage}`
        );
      }

      const data = await response.json();
      return data as T;

    } catch (error) {
      if (error instanceof ExternalApiError) {
        throw error;
      }

      if (retryCount < maxRetries) {
        const delay = baseDelay * Math.pow(2, retryCount);
        const jitter = Math.random() * 1000;
        
        logger.warn(`Instagram API request failed, retrying in ${delay + jitter}ms`, {
          endpoint,
          retryCount: retryCount + 1,
          error: error instanceof Error ? error.message : String(error)
        });

        await new Promise(resolve => setTimeout(resolve, delay + jitter));
        return this.makeRequest<T>(endpoint, options, retryCount + 1);
      }

      throw new ExternalApiError(
        'Instagram',
        `Request failed after ${maxRetries} retries: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error : undefined
      );
    }
  }

  /**
   * Upload image to Instagram and create media object
   */
  async uploadImage(imageUrl: string, caption: string): Promise<string> {
    if (!this.rateLimiter.canMakePost()) {
      throw new ExternalApiError(
        'Instagram',
        'Daily post limit exceeded'
      );
    }

    const endpoint = `/${this.businessAccountId}/media`;
    
    logger.info(`Uploading image to Instagram: ${imageUrl}`);

    const response = await this.makeRequest<InstagramMediaResponse>(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        image_url: imageUrl,
        caption: caption,
        media_type: 'IMAGE'
      }),
    });

    logger.info(`Image uploaded to Instagram with media ID: ${response.id}`);
    return response.id;
  }

  /**
   * Publish a media object to Instagram
   */
  async publishMedia(mediaId: string): Promise<string> {
    const endpoint = `/${this.businessAccountId}/media_publish`;
    
    logger.info(`Publishing media to Instagram: ${mediaId}`);

    const response = await this.makeRequest<InstagramPublishResponse>(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        creation_id: mediaId
      }),
    });

    this.rateLimiter.recordPost();
    
    logger.info(`Media published to Instagram with post ID: ${response.id}`);
    return response.id;
  }

  /**
   * Upload and publish image in one operation
   */
  async publishPost(imageUrl: string, caption: string): Promise<string> {
    logger.info('Starting Instagram post publication process');

    try {
      // Step 1: Upload image and create media object
      const mediaId = await this.uploadImage(imageUrl, caption);
      
      // Step 2: Publish the media object
      const postId = await this.publishMedia(mediaId);
      
      logger.info(`Successfully published post to Instagram with ID: ${postId}`);
      return postId;

    } catch (error) {
      logger.error('Failed to publish post to Instagram', {
        imageUrl,
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get account information
   */
  async getAccountInfo(): Promise<{ id: string; username: string; name: string }> {
    const endpoint = `/${this.businessAccountId}?fields=id,username,name`;
    
    logger.debug('Fetching Instagram account information');

    const response = await this.makeRequest<{ id: string; username: string; name: string }>(endpoint);
    
    logger.debug('Successfully fetched Instagram account information', {
      id: response.id,
      username: response.username
    });

    return response;
  }

  /**
   * Test API connection and credentials
   */
  async testConnection(): Promise<boolean> {
    try {
      await this.getAccountInfo();
      logger.info('Instagram API connection test successful');
      return true;
    } catch (error) {
      logger.error('Instagram API connection test failed', {
        error: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  }
}

// Export singleton instance
export const instagramClient = new InstagramClient();