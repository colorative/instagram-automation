import { config } from '../config';
import { logger } from '../utils/logger';
import { PostItem, PostStatus, TimeWindow, ValidationError } from '../types';
import { PostItemRepository } from '../database/repositories/post-item.repository';

export interface SchedulingOptions {
  postingWindows: TimeWindow[];
  minSpacingHours: number;
  timezone: string;
}

export class SchedulingService {
  private readonly postItemRepository: PostItemRepository;
  private readonly defaultOptions: SchedulingOptions;

  constructor(postItemRepository: PostItemRepository) {
    this.postItemRepository = postItemRepository;
    this.defaultOptions = {
      postingWindows: [
        { start: 9, end: 11 },   // Morning window: 9-11 AM
        { start: 14, end: 16 },  // Afternoon window: 2-4 PM
        { start: 19, end: 21 }   // Evening window: 7-9 PM
      ],
      minSpacingHours: config.automation.minSpacingHours,
      timezone: 'UTC' // Default to UTC, can be configured per user
    };
  }

  /**
   * Validate if a scheduled time falls within posting windows
   */
  validateScheduleTime(
    scheduledAt: Date, 
    options: Partial<SchedulingOptions> = {}
  ): boolean {
    const opts = { ...this.defaultOptions, ...options };
    
    // Convert to the specified timezone (for now, we'll work with UTC)
    const hour = scheduledAt.getUTCHours();
    
    // Check if the hour falls within any posting window
    const isInWindow = opts.postingWindows.some(window => {
      if (window.start <= window.end) {
        // Normal window (e.g., 9-11)
        return hour >= window.start && hour <= window.end;
      } else {
        // Overnight window (e.g., 22-2)
        return hour >= window.start || hour <= window.end;
      }
    });

    if (!isInWindow) {
      logger.debug(`Scheduled time ${scheduledAt.toISOString()} is outside posting windows`, {
        hour,
        postingWindows: opts.postingWindows
      });
      return false;
    }

    return true;
  }

  /**
   * Check if minimum spacing is maintained between posts
   */
  async validateMinimumSpacing(
    scheduledAt: Date,
    excludePostId?: string,
    options: Partial<SchedulingOptions> = {}
  ): Promise<boolean> {
    const opts = { ...this.defaultOptions, ...options };
    
    // Get all scheduled and posted items for the same day
    const dayStart = new Date(scheduledAt);
    dayStart.setUTCHours(0, 0, 0, 0);
    
    const dayEnd = new Date(scheduledAt);
    dayEnd.setUTCHours(23, 59, 59, 999);

    try {
      const existingPosts = await this.postItemRepository.findByDateRange(dayStart, dayEnd);
      
      // Filter out the current post if we're updating
      const otherPosts = excludePostId 
        ? existingPosts.filter(post => post.id !== excludePostId)
        : existingPosts;

      // Check spacing with each existing post
      for (const post of otherPosts) {
        const existingTime = post.scheduledAt || post.publishedAt;
        if (!existingTime) continue;

        const timeDiffMs = Math.abs(scheduledAt.getTime() - existingTime.getTime());
        const timeDiffHours = timeDiffMs / (1000 * 60 * 60);

        if (timeDiffHours < opts.minSpacingHours) {
          logger.debug(`Minimum spacing violation: ${timeDiffHours} hours < ${opts.minSpacingHours} hours`, {
            scheduledAt: scheduledAt.toISOString(),
            existingTime: existingTime.toISOString(),
            postId: post.id
          });
          return false;
        }
      }

      return true;
    } catch (error) {
      logger.error('Error validating minimum spacing', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Find the next available time slot for posting
   */
  async findNextAvailableSlot(
    startDate: Date = new Date(),
    options: Partial<SchedulingOptions> = {}
  ): Promise<Date> {
    const opts = { ...this.defaultOptions, ...options };
    let currentDate = new Date(startDate);
    
    // Look up to 7 days ahead
    const maxDays = 7;
    let daysChecked = 0;

    while (daysChecked < maxDays) {
      // Try each posting window for the current day
      for (const window of opts.postingWindows) {
        const candidates = this.generateTimeSlots(currentDate, window, opts.minSpacingHours);
        
        for (const candidate of candidates) {
          // Skip past times
          if (candidate <= new Date()) {
            continue;
          }

          // Check if this slot maintains minimum spacing
          const hasValidSpacing = await this.validateMinimumSpacing(candidate, undefined, options);
          
          if (hasValidSpacing) {
            logger.info(`Found available time slot: ${candidate.toISOString()}`);
            return candidate;
          }
        }
      }

      // Move to next day
      currentDate.setUTCDate(currentDate.getUTCDate() + 1);
      currentDate.setUTCHours(0, 0, 0, 0);
      daysChecked++;
    }

    throw new ValidationError(`No available time slots found within ${maxDays} days`);
  }

  /**
   * Generate time slots within a posting window
   */
  private generateTimeSlots(date: Date, window: TimeWindow, minSpacingHours: number): Date[] {
    const slots: Date[] = [];
    const slotDate = new Date(date);
    
    // Generate slots every minSpacingHours within the window
    let currentHour = window.start;
    
    while (currentHour <= window.end) {
      slotDate.setUTCHours(currentHour, 0, 0, 0);
      slots.push(new Date(slotDate));
      
      currentHour += minSpacingHours;
      
      // Handle overnight windows
      if (window.start > window.end && currentHour > 23) {
        currentHour = 0;
        if (currentHour > window.end) break;
      }
    }

    return slots;
  }

  /**
   * Schedule a post for the next available time slot
   */
  async schedulePost(
    postId: string,
    options: Partial<SchedulingOptions> = {}
  ): Promise<PostItem> {
    logger.info(`Scheduling post ${postId}`);

    try {
      // Find the next available slot
      const scheduledAt = await this.findNextAvailableSlot(new Date(), options);
      
      // Update the post with the scheduled time
      const updatedPost = await this.postItemRepository.update(postId, {
        scheduledAt,
        status: PostStatus.SCHEDULED
      });

      logger.info(`Post ${postId} scheduled for ${scheduledAt.toISOString()}`);
      return updatedPost;

    } catch (error) {
      logger.error(`Failed to schedule post ${postId}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Reschedule a post to a specific time
   */
  async reschedulePost(
    postId: string,
    newScheduledAt: Date,
    options: Partial<SchedulingOptions> = {}
  ): Promise<PostItem> {
    logger.info(`Rescheduling post ${postId} to ${newScheduledAt.toISOString()}`);

    // Validate the new scheduled time
    if (!this.validateScheduleTime(newScheduledAt, options)) {
      throw new ValidationError('Scheduled time is outside posting windows');
    }

    const hasValidSpacing = await this.validateMinimumSpacing(newScheduledAt, postId, options);
    if (!hasValidSpacing) {
      throw new ValidationError(`Minimum spacing of ${this.defaultOptions.minSpacingHours} hours not maintained`);
    }

    try {
      const updatedPost = await this.postItemRepository.update(postId, {
        scheduledAt: newScheduledAt,
        status: PostStatus.SCHEDULED
      });

      logger.info(`Post ${postId} rescheduled to ${newScheduledAt.toISOString()}`);
      return updatedPost;

    } catch (error) {
      logger.error(`Failed to reschedule post ${postId}`, {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get posts scheduled for a specific date range
   */
  async getScheduledPosts(startDate: Date, endDate: Date): Promise<PostItem[]> {
    try {
      const posts = await this.postItemRepository.findByDateRange(startDate, endDate);
      return posts.filter(post => 
        post.status === PostStatus.SCHEDULED && 
        post.scheduledAt &&
        post.scheduledAt >= startDate &&
        post.scheduledAt <= endDate
      );
    } catch (error) {
      logger.error('Failed to get scheduled posts', {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Get posts ready for publishing (scheduled time has passed)
   */
  async getPostsReadyForPublishing(): Promise<PostItem[]> {
    const now = new Date();
    
    try {
      const scheduledPosts = await this.postItemRepository.findByStatus(PostStatus.SCHEDULED);
      
      return scheduledPosts.filter(post => 
        post.scheduledAt && 
        post.scheduledAt <= now
      );
    } catch (error) {
      logger.error('Failed to get posts ready for publishing', {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  /**
   * Distribute posts evenly within posting windows for a given day
   */
  async distributePostsEvenly(
    postIds: string[],
    targetDate: Date,
    options: Partial<SchedulingOptions> = {}
  ): Promise<PostItem[]> {
    const opts = { ...this.defaultOptions, ...options };
    
    if (postIds.length === 0) {
      return [];
    }

    logger.info(`Distributing ${postIds.length} posts evenly on ${targetDate.toDateString()}`);

    // Generate all available slots for the target date
    const allSlots: Date[] = [];
    for (const window of opts.postingWindows) {
      const windowSlots = this.generateTimeSlots(targetDate, window, opts.minSpacingHours);
      allSlots.push(...windowSlots);
    }

    // Sort slots chronologically
    allSlots.sort((a, b) => a.getTime() - b.getTime());

    // Filter out slots that don't maintain minimum spacing with existing posts
    const availableSlots: Date[] = [];
    for (const slot of allSlots) {
      const hasValidSpacing = await this.validateMinimumSpacing(slot, undefined, options);
      if (hasValidSpacing) {
        availableSlots.push(slot);
      }
    }

    if (availableSlots.length < postIds.length) {
      throw new ValidationError(
        `Not enough available slots (${availableSlots.length}) for ${postIds.length} posts on ${targetDate.toDateString()}`
      );
    }

    // Assign posts to slots
    const updatedPosts: PostItem[] = [];
    for (let i = 0; i < postIds.length; i++) {
      const postId = postIds[i];
      if (!postId) {
        logger.warn(`Skipping undefined postId at index ${i}`);
        continue;
      }
      
      const scheduledAt = availableSlots[i];
      if (!scheduledAt) {
        logger.warn(`No available slot for post ${postId}`);
        continue;
      }

      const updatedPost = await this.postItemRepository.update(postId, {
        scheduledAt,
        status: PostStatus.SCHEDULED
      });

      updatedPosts.push(updatedPost);
      
      logger.debug(`Post ${postId} scheduled for ${scheduledAt.toISOString()}`);
    }

    logger.info(`Successfully distributed ${postIds.length} posts evenly`);
    return updatedPosts;
  }

  /**
   * Convert time to different timezone (placeholder for future timezone support)
   */
  private convertToTimezone(date: Date, timezone: string): Date {
    // For now, we'll work with UTC
    // In a full implementation, you'd use a library like date-fns-tz or moment-timezone
    return new Date(date);
  }
}

// Export singleton instance
import { postItemRepository } from '../database/repositories/post-item.repository';

export const schedulingService = new SchedulingService(postItemRepository);