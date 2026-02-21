import { config } from '../config';
import { logger } from '../utils/logger';
import { DribbbleApiResponse, ExternalApiError } from '../types';

interface RateLimiter {
  requests: number[];
  limit: number;
  windowMs: number;
}

export class DribbbleClient {
  private readonly apiKey: string;
  private readonly baseUrl = 'https://api.dribbble.com/v2';
  private readonly rateLimiter: RateLimiter;

  constructor() {
    if (!config.apis.dribbble.clientId || !config.apis.dribbble.clientSecret) {
      throw new Error('Dribbble OAuth2 credentials are required');
    }
    this.apiKey = config.apis.dribbble.clientId; // Use client ID as API key for now
    this.rateLimiter = {
      requests: [],
      limit: config.apis.dribbble.rateLimit,
      windowMs: 60 * 1000, // 1 minute
    };

    if (!this.apiKey) {
      throw new Error('Dribbble API key is required');
    }
  }

  /**
   * Check if we can make a request within rate limits
   */
  private canMakeRequest(): boolean {
    const now = Date.now();
    const windowStart = now - this.rateLimiter.windowMs;
    
    // Remove old requests outside the window
    this.rateLimiter.requests = this.rateLimiter.requests.filter(
      timestamp => timestamp > windowStart
    );

    return this.rateLimiter.requests.length < this.rateLimiter.limit;
  }

  /**
   * Wait until we can make a request
   */
  private async waitForRateLimit(): Promise<void> {
    if (this.canMakeRequest()) {
      return;
    }

    const oldestRequest = Math.min(...this.rateLimiter.requests);
    const waitTime = oldestRequest + this.rateLimiter.windowMs - Date.now() + 100; // Add 100ms buffer

    logger.info(`Rate limit reached, waiting ${waitTime}ms`);
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }

  /**
   * Make HTTP request with retry logic and exponential backoff
   */
  private async makeRequest<T>(
    endpoint: string,
    options: RequestInit = {},
    attempt: number = 1
  ): Promise<T> {
    const maxAttempts = 3;
    const baseDelay = 1000; // 1 second

    try {
      // Wait for rate limit if needed
      await this.waitForRateLimit();

      const url = `${this.baseUrl}${endpoint}`;
      const response = await fetch(url, {
        ...options,
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          ...options.headers,
        },
      });

      // Record successful request for rate limiting
      this.rateLimiter.requests.push(Date.now());

      if (!response.ok) {
        const errorText = await response.text();
        throw new ExternalApiError(
          'Dribbble',
          `HTTP ${response.status}: ${errorText}`
        );
      }

      const data = await response.json();
      logger.debug(`Dribbble API request successful: ${endpoint}`);
      return data as T;

    } catch (error) {
      logger.error(`Dribbble API request failed (attempt ${attempt}/${maxAttempts}):`, {
        endpoint,
        error: error instanceof Error ? error.message : String(error),
      });

      if (attempt >= maxAttempts) {
        throw error instanceof ExternalApiError 
          ? error 
          : new ExternalApiError('Dribbble', `Request failed after ${maxAttempts} attempts`, error as Error);
      }

      // Exponential backoff with jitter
      const delay = baseDelay * Math.pow(2, attempt - 1) + Math.random() * 1000;
      logger.info(`Retrying Dribbble API request in ${delay}ms`);
      await new Promise(resolve => setTimeout(resolve, delay));

      return this.makeRequest<T>(endpoint, options, attempt + 1);
    }
  }

  /**
   * Fetch trending shots from Dribbble
   */
  async getTrendingShots(page: number = 1, perPage: number = 100): Promise<DribbbleApiResponse[]> {
    const endpoint = `/shots?sort=recent&timeframe=day&page=${page}&per_page=${perPage}`;
    
    logger.info(`Fetching trending shots from Dribbble (page ${page}, ${perPage} per page)`);
    
    const response = await this.makeRequest<DribbbleApiResponse[]>(endpoint);
    
    logger.info(`Successfully fetched ${response.length} shots from Dribbble`);
    return response;
  }

  /**
   * Get shot details by ID
   */
  async getShotById(id: number): Promise<DribbbleApiResponse> {
    const endpoint = `/shots/${id}`;
    
    logger.debug(`Fetching shot details for ID: ${id}`);
    
    const response = await this.makeRequest<DribbbleApiResponse>(endpoint);
    
    logger.debug(`Successfully fetched shot details for ID: ${id}`);
    return response;
  }

  /**
   * Get current rate limit status
   */
  getRateLimitStatus(): { remaining: number; resetTime: number } {
    const now = Date.now();
    const windowStart = now - this.rateLimiter.windowMs;
    
    // Clean up old requests
    this.rateLimiter.requests = this.rateLimiter.requests.filter(
      timestamp => timestamp > windowStart
    );

    const remaining = Math.max(0, this.rateLimiter.limit - this.rateLimiter.requests.length);
    const oldestRequest = this.rateLimiter.requests.length > 0 
      ? Math.min(...this.rateLimiter.requests)
      : now;
    const resetTime = oldestRequest + this.rateLimiter.windowMs;

    return { remaining, resetTime };
  }
}

// Export singleton instance
export const dribbbleClient = new DribbbleClient();