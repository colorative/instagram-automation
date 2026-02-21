import { PostItem, PendingReviewNotification } from '../types';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { SystemConfigRepository } from '../database/repositories/system-config.repository';
import { logger } from '../utils/logger';

export interface NotificationConfig {
  pendingReviewTimeoutHours: number;
  enableEmailNotifications: boolean;
  enableSlackNotifications: boolean;
  adminEmail?: string;
  slackWebhookUrl?: string;
}

export interface NotificationResult {
  sent: boolean;
  method: 'email' | 'slack' | 'log';
  error?: string;
}

export class NotificationService {
  constructor(
    private postItemRepository: PostItemRepository,
    private systemConfigRepository: SystemConfigRepository
  ) {}

  /**
   * Get notification configuration
   */
  async getNotificationConfig(): Promise<NotificationConfig> {
    const config = await this.systemConfigRepository.get('notifications');
    
    return {
      pendingReviewTimeoutHours: 48, // Fixed as per requirements
      enableEmailNotifications: config?.value?.enableEmail as boolean || false,
      enableSlackNotifications: config?.value?.enableSlack as boolean || false,
      adminEmail: config?.value?.adminEmail as string,
      slackWebhookUrl: config?.value?.slackWebhookUrl as string
    };
  }

  /**
   * Update notification configuration
   */
  async updateNotificationConfig(config: Partial<NotificationConfig>): Promise<NotificationConfig> {
    const currentConfig = await this.getNotificationConfig();
    const updatedConfig = { ...currentConfig, ...config };
    
    await this.systemConfigRepository.set('notifications', {
      enableEmail: updatedConfig.enableEmailNotifications,
      enableSlack: updatedConfig.enableSlackNotifications,
      adminEmail: updatedConfig.adminEmail,
      slackWebhookUrl: updatedConfig.slackWebhookUrl
    });

    logger.info('Notification configuration updated', { config });
    
    return updatedConfig;
  }

  /**
   * Check for posts pending review that exceed timeout and send notifications
   */
  async checkPendingReviewTimeouts(): Promise<PendingReviewNotification[]> {
    const config = await this.getNotificationConfig();
    const overdueItems = await this.postItemRepository.findPendingReviewOlderThan(
      config.pendingReviewTimeoutHours
    );

    const notifications: PendingReviewNotification[] = overdueItems.map(postItem => {
      const hoursOverdue = Math.floor(
        (Date.now() - postItem.createdAt.getTime()) / (1000 * 60 * 60)
      ) - config.pendingReviewTimeoutHours;

      return {
        postId: postItem.id,
        title: this.truncateTitle(postItem.caption),
        hoursOverdue: Math.max(0, hoursOverdue),
        createdAt: postItem.createdAt,
        designShotId: postItem.designShotId
      };
    });

    if (notifications.length > 0) {
      await this.sendPendingReviewNotifications(notifications);
    }

    return notifications;
  }

  /**
   * Send notifications for pending review timeouts
   */
  private async sendPendingReviewNotifications(
    notifications: PendingReviewNotification[]
  ): Promise<NotificationResult[]> {
    const config = await this.getNotificationConfig();
    const results: NotificationResult[] = [];

    // Always log the notifications
    logger.warn(`${notifications.length} posts pending review have exceeded timeout`, {
      count: notifications.length,
      posts: notifications.map(n => ({
        postId: n.postId,
        title: n.title,
        hoursOverdue: n.hoursOverdue
      }))
    });

    results.push({ sent: true, method: 'log' });

    // Send email notifications if configured
    if (config.enableEmailNotifications && config.adminEmail) {
      try {
        await this.sendEmailNotification(notifications, config.adminEmail);
        results.push({ sent: true, method: 'email' });
      } catch (error: any) {
        logger.error('Failed to send email notification:', error);
        results.push({ sent: false, method: 'email', error: error.message });
      }
    }

    // Send Slack notifications if configured
    if (config.enableSlackNotifications && config.slackWebhookUrl) {
      try {
        await this.sendSlackNotification(notifications, config.slackWebhookUrl);
        results.push({ sent: true, method: 'slack' });
      } catch (error: any) {
        logger.error('Failed to send Slack notification:', error);
        results.push({ sent: false, method: 'slack', error: error.message });
      }
    }

    return results;
  }

  /**
   * Send email notification (placeholder implementation)
   */
  private async sendEmailNotification(
    notifications: PendingReviewNotification[],
    adminEmail: string
  ): Promise<void> {
    // This is a placeholder implementation
    // In a real system, you would integrate with an email service like SendGrid, AWS SES, etc.
    
    const subject = `Instagram Automation: ${notifications.length} posts pending review`;
    const body = this.formatEmailBody(notifications);
    
    logger.info('Email notification would be sent', {
      to: adminEmail,
      subject,
      postCount: notifications.length
    });
    
    // TODO: Implement actual email sending
    // Example with a hypothetical email service:
    // await emailService.send({
    //   to: adminEmail,
    //   subject,
    //   html: body
    // });
  }

  /**
   * Send Slack notification (placeholder implementation)
   */
  private async sendSlackNotification(
    notifications: PendingReviewNotification[],
    webhookUrl: string
  ): Promise<void> {
    // This is a placeholder implementation
    // In a real system, you would make HTTP requests to the Slack webhook
    
    const message = this.formatSlackMessage(notifications);
    
    logger.info('Slack notification would be sent', {
      webhookUrl: webhookUrl.substring(0, 50) + '...',
      postCount: notifications.length
    });
    
    // TODO: Implement actual Slack webhook call
    // Example:
    // await fetch(webhookUrl, {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify({ text: message })
    // });
  }

  /**
   * Format email body for pending review notifications
   */
  private formatEmailBody(notifications: PendingReviewNotification[]): string {
    const postList = notifications
      .map(n => `• ${n.title} (${n.hoursOverdue}h overdue) - Post ID: ${n.postId}`)
      .join('\n');

    return `
      <h2>Posts Pending Review - Timeout Alert</h2>
      <p>The following ${notifications.length} posts have been pending review for more than 48 hours:</p>
      <pre>${postList}</pre>
      <p>Please review these posts in the admin dashboard to approve or reject them.</p>
      <p>Timestamp: ${new Date().toISOString()}</p>
    `;
  }

  /**
   * Format Slack message for pending review notifications
   */
  private formatSlackMessage(notifications: PendingReviewNotification[]): string {
    const postList = notifications
      .slice(0, 5) // Limit to first 5 to avoid message length issues
      .map(n => `• ${n.title} (${n.hoursOverdue}h overdue)`)
      .join('\n');

    const moreCount = notifications.length > 5 ? notifications.length - 5 : 0;
    const moreText = moreCount > 0 ? `\n... and ${moreCount} more posts` : '';

    return `🚨 *Instagram Automation Alert*\n\n${notifications.length} posts pending review for 48+ hours:\n\n${postList}${moreText}\n\nPlease check the admin dashboard.`;
  }

  /**
   * Truncate post title for notifications
   */
  private truncateTitle(caption: string, maxLength: number = 50): string {
    if (caption.length <= maxLength) {
      return caption;
    }
    return caption.substring(0, maxLength - 3) + '...';
  }

  /**
   * Send immediate notification for critical system events
   */
  async sendCriticalAlert(
    title: string,
    message: string,
    context?: Record<string, unknown>
  ): Promise<NotificationResult[]> {
    logger.error(`CRITICAL ALERT: ${title}`, { message, context });

    const config = await this.getNotificationConfig();
    const results: NotificationResult[] = [{ sent: true, method: 'log' }];

    // Send critical alerts via all configured channels
    if (config.enableEmailNotifications && config.adminEmail) {
      try {
        await this.sendCriticalEmailAlert(title, message, config.adminEmail);
        results.push({ sent: true, method: 'email' });
      } catch (error: any) {
        results.push({ sent: false, method: 'email', error: error.message });
      }
    }

    if (config.enableSlackNotifications && config.slackWebhookUrl) {
      try {
        await this.sendCriticalSlackAlert(title, message, config.slackWebhookUrl);
        results.push({ sent: true, method: 'slack' });
      } catch (error: any) {
        results.push({ sent: false, method: 'slack', error: error.message });
      }
    }

    return results;
  }

  /**
   * Send critical email alert
   */
  private async sendCriticalEmailAlert(
    title: string,
    message: string,
    adminEmail: string
  ): Promise<void> {
    logger.info('Critical email alert would be sent', {
      to: adminEmail,
      title,
      message
    });
    
    // TODO: Implement actual email sending for critical alerts
  }

  /**
   * Send critical Slack alert
   */
  private async sendCriticalSlackAlert(
    title: string,
    message: string,
    webhookUrl: string
  ): Promise<void> {
    const slackMessage = `🚨 *CRITICAL ALERT: ${title}*\n\n${message}\n\nTimestamp: ${new Date().toISOString()}`;
    
    logger.info('Critical Slack alert would be sent', {
      webhookUrl: webhookUrl.substring(0, 50) + '...',
      title
    });
    
    // TODO: Implement actual Slack webhook call for critical alerts
  }

  /**
   * Get notification statistics
   */
  async getNotificationStats(): Promise<{
    pendingReviewCount: number;
    overdueCount: number;
    averageReviewTimeHours: number;
    lastNotificationSent?: Date;
  }> {
    const config = await this.getNotificationConfig();
    
    const [pendingPosts, overduePosts] = await Promise.all([
      this.postItemRepository.findByStatus('pending_review' as any),
      this.postItemRepository.findPendingReviewOlderThan(config.pendingReviewTimeoutHours)
    ]);

    // Calculate average review time
    let averageReviewTimeHours = 0;
    if (pendingPosts.length > 0) {
      const totalReviewTime = pendingPosts.reduce((sum, post) => {
        return sum + (Date.now() - post.createdAt.getTime());
      }, 0);
      
      averageReviewTimeHours = totalReviewTime / (pendingPosts.length * 1000 * 60 * 60);
    }

    const result: {
      pendingReviewCount: number;
      overdueCount: number;
      averageReviewTimeHours: number;
      lastNotificationSent?: Date;
    } = {
      pendingReviewCount: pendingPosts.length,
      overdueCount: overduePosts.length,
      averageReviewTimeHours: Math.round(averageReviewTimeHours * 100) / 100,
    };

    // TODO: Track last notification sent timestamp
    // result.lastNotificationSent = lastNotificationDate;

    return result;
  }
}