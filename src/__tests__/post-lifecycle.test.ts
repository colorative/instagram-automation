import { PostLifecycleService } from '../services/post-lifecycle';
import { AutomationModeService } from '../services/automation-mode';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { SystemConfigRepository } from '../database/repositories/system-config.repository';
import { PostStatus, DesignShot, PostItem, ValidationError, NotFoundError } from '../types';

// Mock the repositories
jest.mock('../database/repositories/post-item.repository');
jest.mock('../database/repositories/system-config.repository');

describe('PostLifecycleService', () => {
  let postLifecycleService: PostLifecycleService;
  let automationModeService: AutomationModeService;
  let mockPostItemRepository: jest.Mocked<PostItemRepository>;
  let mockSystemConfigRepository: jest.Mocked<SystemConfigRepository>;

  const mockDesignShot: DesignShot = {
    id: 'design-shot-1',
    dribbbleId: 12345,
    title: 'Test Design',
    description: 'A test design shot',
    imageUrl: 'https://example.com/image.jpg',
    authorName: 'Test Designer',
    authorUrl: 'https://dribbble.com/testdesigner',
    likes: 100,
    views: 1000,
    comments: 10,
    createdAt: new Date(),
    aspectRatio: '1:1',
    tags: ['design', 'ui']
  };

  const mockPostItem: PostItem = {
    id: 'post-item-1',
    designShotId: 'design-shot-1',
    status: PostStatus.DRAFT,
    score: 170,
    caption: 'Test caption with designer credit',
    hashtags: ['#design', '#ui'],
    localImagePath: null,
    scheduledAt: null,
    publishedAt: null,
    instagramPostId: null,
    errorMessage: null,
    retryCount: 0,
    createdAt: new Date(),
    updatedAt: new Date()
  };

  beforeEach(() => {
    mockPostItemRepository = new PostItemRepository() as jest.Mocked<PostItemRepository>;
    mockSystemConfigRepository = new SystemConfigRepository() as jest.Mocked<SystemConfigRepository>;
    
    postLifecycleService = new PostLifecycleService(
      mockPostItemRepository,
      mockSystemConfigRepository
    );
    
    automationModeService = new AutomationModeService(
      mockSystemConfigRepository,
      mockPostItemRepository
    );

    // Reset all mocks
    jest.clearAllMocks();
  });

  describe('createPostItem', () => {
    it('should create a post item with DRAFT status', async () => {
      mockSystemConfigRepository.getAutomationMode.mockResolvedValue('review');
      mockPostItemRepository.create.mockResolvedValue(mockPostItem);

      const result = await postLifecycleService.createPostItem(
        mockDesignShot,
        'Test caption',
        ['#design'],
        170
      );

      expect(mockPostItemRepository.create).toHaveBeenCalledWith({
        designShotId: mockDesignShot.id,
        status: PostStatus.DRAFT,
        score: 170,
        caption: 'Test caption',
        hashtags: ['#design'],
        localImagePath: null,
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0
      });

      expect(result).toEqual(mockPostItem);
    });
  });

  describe('processPostForAutomation', () => {
    it('should transition DRAFT to SCHEDULED in automatic mode', async () => {
      const draftPost = { ...mockPostItem, status: PostStatus.DRAFT };
      const scheduledPost = { ...mockPostItem, status: PostStatus.SCHEDULED };

      mockPostItemRepository.findById.mockResolvedValue(draftPost);
      mockSystemConfigRepository.getAutomationMode.mockResolvedValue('automatic');
      mockPostItemRepository.updateStatus.mockResolvedValue(scheduledPost);

      const result = await postLifecycleService.processPostForAutomation('post-item-1');

      expect(mockPostItemRepository.updateStatus).toHaveBeenCalledWith(
        'post-item-1',
        PostStatus.SCHEDULED,
        undefined
      );

      expect(result.previousStatus).toBe(PostStatus.DRAFT);
      expect(result.postItem.status).toBe(PostStatus.SCHEDULED);
    });

    it('should transition DRAFT to PENDING_REVIEW in review mode', async () => {
      const draftPost = { ...mockPostItem, status: PostStatus.DRAFT };
      const pendingPost = { ...mockPostItem, status: PostStatus.PENDING_REVIEW };

      mockPostItemRepository.findById.mockResolvedValue(draftPost);
      mockSystemConfigRepository.getAutomationMode.mockResolvedValue('review');
      mockPostItemRepository.updateStatus.mockResolvedValue(pendingPost);

      const result = await postLifecycleService.processPostForAutomation('post-item-1');

      expect(mockPostItemRepository.updateStatus).toHaveBeenCalledWith(
        'post-item-1',
        PostStatus.PENDING_REVIEW,
        undefined
      );

      expect(result.previousStatus).toBe(PostStatus.DRAFT);
      expect(result.postItem.status).toBe(PostStatus.PENDING_REVIEW);
    });

    it('should throw error for invalid status transition', async () => {
      const postedPost = { ...mockPostItem, status: PostStatus.POSTED };

      mockPostItemRepository.findById.mockResolvedValue(postedPost);

      await expect(
        postLifecycleService.processPostForAutomation('post-item-1')
      ).rejects.toThrow('Cannot process post in status posted for automation');
    });

    it('should throw error for non-existent post', async () => {
      mockPostItemRepository.findById.mockResolvedValue(null);

      await expect(
        postLifecycleService.processPostForAutomation('non-existent')
      ).rejects.toThrow('PostItem with id non-existent not found');
    });
  });

  describe('markAsPublished', () => {
    it('should mark scheduled post as published with Instagram ID', async () => {
      const scheduledPost = { ...mockPostItem, status: PostStatus.SCHEDULED };
      const updatedPost = { ...mockPostItem, instagramPostId: 'ig-123', publishedAt: new Date() };
      const publishedPost = { ...mockPostItem, status: PostStatus.POSTED };

      mockPostItemRepository.findById.mockResolvedValue(scheduledPost);
      mockPostItemRepository.update.mockResolvedValue(updatedPost);
      mockPostItemRepository.updateStatus.mockResolvedValue(publishedPost);

      const result = await postLifecycleService.markAsPublished('post-item-1', 'ig-123');

      expect(mockPostItemRepository.update).toHaveBeenCalledWith('post-item-1', {
        instagramPostId: 'ig-123',
        publishedAt: expect.any(Date)
      });

      expect(mockPostItemRepository.updateStatus).toHaveBeenCalledWith(
        'post-item-1',
        PostStatus.POSTED,
        undefined
      );

      expect(result.status).toBe(PostStatus.POSTED);
    });

    it('should throw error when trying to publish non-scheduled post', async () => {
      const draftPost = { ...mockPostItem, status: PostStatus.DRAFT };

      mockPostItemRepository.findById.mockResolvedValue(draftPost);

      await expect(
        postLifecycleService.markAsPublished('post-item-1', 'ig-123')
      ).rejects.toThrow('Cannot mark post as published from status draft');
    });
  });

  describe('approvePost', () => {
    it('should approve pending review post', async () => {
      const pendingPost = { ...mockPostItem, status: PostStatus.PENDING_REVIEW };
      const scheduledPost = { ...mockPostItem, status: PostStatus.SCHEDULED };

      mockPostItemRepository.findById.mockResolvedValue(pendingPost);
      mockPostItemRepository.updateStatus.mockResolvedValue(scheduledPost);

      const result = await postLifecycleService.approvePost('post-item-1');

      expect(mockPostItemRepository.updateStatus).toHaveBeenCalledWith(
        'post-item-1',
        PostStatus.SCHEDULED,
        undefined
      );

      expect(result.status).toBe(PostStatus.SCHEDULED);
    });

    it('should throw error when approving non-pending post', async () => {
      const draftPost = { ...mockPostItem, status: PostStatus.DRAFT };

      mockPostItemRepository.findById.mockResolvedValue(draftPost);

      await expect(
        postLifecycleService.approvePost('post-item-1')
      ).rejects.toThrow('Cannot approve post in status draft');
    });
  });

  describe('rejectPost', () => {
    it('should reject pending review post with reason', async () => {
      const pendingPost = { ...mockPostItem, status: PostStatus.PENDING_REVIEW };
      const rejectedPost = { ...mockPostItem, status: PostStatus.REJECTED };

      mockPostItemRepository.findById.mockResolvedValue(pendingPost);
      mockPostItemRepository.updateStatus.mockResolvedValue(rejectedPost);

      const result = await postLifecycleService.rejectPost('post-item-1', 'Poor quality');

      expect(mockPostItemRepository.updateStatus).toHaveBeenCalledWith(
        'post-item-1',
        PostStatus.REJECTED,
        'Rejected: Poor quality'
      );

      expect(result.status).toBe(PostStatus.REJECTED);
    });
  });

  describe('getPendingReviewNotifications', () => {
    it('should return overdue pending review posts', async () => {
      const overdueDate = new Date(Date.now() - 50 * 60 * 60 * 1000); // 50 hours ago
      const overduePost = { ...mockPostItem, status: PostStatus.PENDING_REVIEW, createdAt: overdueDate };

      mockPostItemRepository.findPendingReviewOlderThan.mockResolvedValue([overduePost]);

      const result = await postLifecycleService.getPendingReviewNotifications(48);

      expect(mockPostItemRepository.findPendingReviewOlderThan).toHaveBeenCalledWith(48);
      expect(result).toHaveLength(1);
      expect(result[0]?.postId).toEqual(overduePost.id);
      expect(result[0]?.designShotId).toEqual(overduePost.designShotId);
      expect(result[0]?.hoursOverdue).toBeGreaterThan(0);
    });
  });

  describe('retryFailedPost', () => {
    it('should retry failed post in automatic mode', async () => {
      const failedPost = { ...mockPostItem, status: PostStatus.FAILED, retryCount: 1 };
      const updatedPost = { ...mockPostItem, errorMessage: null };
      const scheduledPost = { ...mockPostItem, status: PostStatus.SCHEDULED };

      mockPostItemRepository.findById.mockResolvedValue(failedPost);
      mockSystemConfigRepository.getAutomationMode.mockResolvedValue('automatic');
      mockPostItemRepository.update.mockResolvedValue(updatedPost);
      mockPostItemRepository.updateStatus.mockResolvedValue(scheduledPost);

      const result = await postLifecycleService.retryFailedPost('post-item-1');

      expect(mockPostItemRepository.update).toHaveBeenCalledWith('post-item-1', {
        errorMessage: null
      });

      expect(mockPostItemRepository.updateStatus).toHaveBeenCalledWith(
        'post-item-1',
        PostStatus.SCHEDULED,
        undefined
      );

      expect(result.status).toBe(PostStatus.SCHEDULED);
    });

    it('should throw error when retry count exceeds maximum', async () => {
      const failedPost = { ...mockPostItem, status: PostStatus.FAILED, retryCount: 3 };

      mockPostItemRepository.findById.mockResolvedValue(failedPost);

      await expect(
        postLifecycleService.retryFailedPost('post-item-1')
      ).rejects.toThrow('Post has exceeded maximum retry attempts');
    });
  });

  describe('getLifecycleStats', () => {
    it('should return post status counts', async () => {
      mockPostItemRepository.countByStatus
        .mockResolvedValueOnce(5)  // draft
        .mockResolvedValueOnce(3)  // pending_review
        .mockResolvedValueOnce(10) // scheduled
        .mockResolvedValueOnce(25) // posted
        .mockResolvedValueOnce(2)  // failed
        .mockResolvedValueOnce(1); // rejected

      const result = await postLifecycleService.getLifecycleStats();

      expect(result).toEqual({
        draft: 5,
        pendingReview: 3,
        scheduled: 10,
        posted: 25,
        failed: 2,
        rejected: 1
      });
    });
  });
});

describe('AutomationModeService', () => {
  let automationModeService: AutomationModeService;
  let mockSystemConfigRepository: jest.Mocked<SystemConfigRepository>;
  let mockPostItemRepository: jest.Mocked<PostItemRepository>;

  beforeEach(() => {
    mockSystemConfigRepository = new SystemConfigRepository() as jest.Mocked<SystemConfigRepository>;
    mockPostItemRepository = new PostItemRepository() as jest.Mocked<PostItemRepository>;
    
    automationModeService = new AutomationModeService(
      mockSystemConfigRepository,
      mockPostItemRepository
    );

    jest.clearAllMocks();
  });

  describe('switchMode', () => {
    it('should switch from review to automatic mode', async () => {
      mockSystemConfigRepository.getAutomationMode.mockResolvedValue('review');
      mockSystemConfigRepository.setAutomationMode.mockResolvedValue({
        key: 'automation.mode',
        value: { mode: 'automatic' },
        updatedAt: new Date()
      });
      mockPostItemRepository.countByStatus.mockResolvedValue(3);

      const result = await automationModeService.switchMode('automatic');

      expect(mockSystemConfigRepository.setAutomationMode).toHaveBeenCalledWith('automatic');
      expect(result.previousMode).toBe('review');
      expect(result.newMode).toBe('automatic');
      expect(result.affectedNewPosts).toBe(3);
    });

    it('should not change mode if already set', async () => {
      mockSystemConfigRepository.getAutomationMode.mockResolvedValue('automatic');

      const result = await automationModeService.switchMode('automatic');

      expect(mockSystemConfigRepository.setAutomationMode).not.toHaveBeenCalled();
      expect(result.previousMode).toBe('automatic');
      expect(result.newMode).toBe('automatic');
      expect(result.affectedNewPosts).toBe(0);
    });
  });

  describe('getPendingReviewAlerts', () => {
    it('should return pending review alerts', async () => {
      const overdueDate = new Date(Date.now() - 50 * 60 * 60 * 1000);
      const overduePost = {
        id: 'post-item-1',
        designShotId: 'design-shot-1',
        status: PostStatus.PENDING_REVIEW,
        score: 170,
        caption: 'This is a very long caption that should be truncated for display purposes',
        hashtags: ['#design'],
        localImagePath: null,
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: overdueDate,
        updatedAt: new Date()
      };

      mockPostItemRepository.findPendingReviewOlderThan.mockResolvedValue([overduePost]);

      const result = await automationModeService.getPendingReviewAlerts();

      expect(result).toHaveLength(1);
      expect(result[0]?.postId).toBe(overduePost.id);
      expect(result[0]?.title).toBe('This is a very long caption that should be truncat...');
      expect(result[0]?.hoursOverdue).toBeGreaterThan(0);
    });
  });

  describe('validatePostingWindows', () => {
    it('should validate correct posting windows', () => {
      const validWindows = [
        { start: 9, end: 11 },
        { start: 14, end: 16 },
        { start: 19, end: 21 }
      ];

      expect(() => {
        automationModeService.validatePostingWindows(validWindows);
      }).not.toThrow();
    });

    it('should throw error for invalid hour values', () => {
      const invalidWindows = [{ start: -1, end: 25 }];

      expect(() => {
        automationModeService.validatePostingWindows(invalidWindows);
      }).toThrow('Posting window hours must be between 0 and 23');
    });

    it('should throw error for start >= end', () => {
      const invalidWindows = [{ start: 15, end: 14 }];

      expect(() => {
        automationModeService.validatePostingWindows(invalidWindows);
      }).toThrow('Posting window start must be before end');
    });

    it('should throw error for overlapping windows', () => {
      const overlappingWindows = [
        { start: 9, end: 12 },
        { start: 11, end: 14 }
      ];

      expect(() => {
        automationModeService.validatePostingWindows(overlappingWindows);
      }).toThrow('Posting windows cannot overlap');
    });
  });
});