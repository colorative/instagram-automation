import * as fc from 'fast-check';
import { AutomationModeService } from '../services/automation-mode';
import { PostLifecycleService } from '../services/post-lifecycle';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { SystemConfigRepository } from '../database/repositories/system-config.repository';
import { PostStatus, DesignShot } from '../types';

// Mock the repositories
jest.mock('../database/repositories/post-item.repository');
jest.mock('../database/repositories/system-config.repository');

// Feature: instagram-automation, Property 11: Automation Mode Behavior Consistency
describe('Property 11: Automation Mode Behavior Consistency', () => {
  let automationModeService: AutomationModeService;
  let postLifecycleService: PostLifecycleService;
  let mockPostItemRepository: jest.Mocked<PostItemRepository>;
  let mockSystemConfigRepository: jest.Mocked<SystemConfigRepository>;

  beforeAll(() => {
    mockPostItemRepository = new PostItemRepository() as jest.Mocked<PostItemRepository>;
    mockSystemConfigRepository = new SystemConfigRepository() as jest.Mocked<SystemConfigRepository>;

    automationModeService = new AutomationModeService(
      mockSystemConfigRepository,
      mockPostItemRepository
    );

    postLifecycleService = new PostLifecycleService(
      mockPostItemRepository,
      mockSystemConfigRepository
    );
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // Generators for test data
  const automationModeArb = fc.constantFrom('automatic' as const, 'review' as const);

  const designShotArb = fc.record({
    id: fc.uuid(),
    dribbbleId: fc.integer({ min: 1, max: 1000000 }),
    title: fc.string({ minLength: 1, maxLength: 255 }).filter(s => s.trim().length > 0),
    description: fc.oneof(fc.string({ maxLength: 1000 }), fc.constant(null)),
    imageUrl: fc.webUrl(),
    authorName: fc.string({ minLength: 1, maxLength: 100 }).filter(s => s.trim().length > 0),
    authorUrl: fc.webUrl(),
    likes: fc.integer({ min: 0, max: 100000 }),
    views: fc.integer({ min: 0, max: 1000000 }),
    comments: fc.integer({ min: 0, max: 10000 }),
    aspectRatio: fc.constantFrom('1:1' as const, '4:5' as const),
    tags: fc.array(fc.string({ minLength: 1, maxLength: 50 }), { maxLength: 20 }),
    createdAt: fc.date({ min: new Date('2020-01-01'), max: new Date() })
  });

  const postItemDataArb = fc.record({
    caption: fc.string({ minLength: 1, maxLength: 2000 }).filter(s => s.trim().length > 0),
    hashtags: fc.array(fc.string({ minLength: 1, maxLength: 30 }), { maxLength: 30 }),
    score: fc.float({ min: 0, max: 100000, noNaN: true })
  });

  test('Automatic mode consistently processes posts without human intervention', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.tuple(designShotArb, postItemDataArb), { minLength: 1, maxLength: 5 }),
      async (postDataArray) => {
        // Property: In automatic mode, all posts should transition from DRAFT to SCHEDULED
        
        // Clear mocks for this iteration
        jest.clearAllMocks();
        
        // Set up automatic mode
        mockSystemConfigRepository.getAutomationMode.mockResolvedValue('automatic');
        
        const results: Array<{ designShot: DesignShot; expectedStatus: PostStatus }> = [];
        
        for (const [designShot, postData] of postDataArray) {
          // Mock post creation
          const mockPostItem = {
            id: 'post-' + Math.random().toString(36).substr(2, 9),
            designShotId: designShot.id,
            status: PostStatus.DRAFT,
            score: postData.score,
            caption: postData.caption,
            hashtags: postData.hashtags,
            localImagePath: null,
            scheduledAt: null,
            publishedAt: null,
            instagramPostId: null,
            errorMessage: null,
            retryCount: 0,
            createdAt: new Date(),
            updatedAt: new Date()
          };

          mockPostItemRepository.create.mockResolvedValueOnce(mockPostItem);
          // Mock findById to be called twice: once in processPostForAutomation, once in transitionStatus
          mockPostItemRepository.findById.mockResolvedValueOnce(mockPostItem);
          mockPostItemRepository.findById.mockResolvedValueOnce(mockPostItem);
          
          // Mock status update to SCHEDULED
          const scheduledPost = { ...mockPostItem, status: PostStatus.SCHEDULED };
          mockPostItemRepository.updateStatus.mockResolvedValueOnce(scheduledPost);

          // Create post item
          const createdPost = await postLifecycleService.createPostItem(
            designShot,
            postData.caption,
            postData.hashtags,
            postData.score
          );

          // Process for automation
          const result = await postLifecycleService.processPostForAutomation(createdPost.id);

          // Verify automatic mode behavior: DRAFT → SCHEDULED (no human intervention)
          expect(result.previousStatus).toBe(PostStatus.DRAFT);
          expect(result.postItem.status).toBe(PostStatus.SCHEDULED);
          
          results.push({ designShot, expectedStatus: PostStatus.SCHEDULED });
        }

        // Verify all posts were processed consistently in automatic mode
        expect(results.every(r => r.expectedStatus === PostStatus.SCHEDULED)).toBe(true);
        
        return true;
      }
    ), { numRuns: 10 });
  });

  test('Review mode consistently requires human approval for all posts', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.tuple(designShotArb, postItemDataArb), { minLength: 1, maxLength: 5 }),
      async (postDataArray) => {
        // Property: In review mode, all posts should transition from DRAFT to PENDING_REVIEW
        
        // Clear mocks for this iteration
        jest.clearAllMocks();
        
        // Set up review mode
        mockSystemConfigRepository.getAutomationMode.mockResolvedValue('review');
        
        const results: Array<{ designShot: DesignShot; expectedStatus: PostStatus }> = [];
        
        for (const [designShot, postData] of postDataArray) {
          // Mock post creation
          const mockPostItem = {
            id: 'post-' + Math.random().toString(36).substr(2, 9),
            designShotId: designShot.id,
            status: PostStatus.DRAFT,
            score: postData.score,
            caption: postData.caption,
            hashtags: postData.hashtags,
            localImagePath: null,
            scheduledAt: null,
            publishedAt: null,
            instagramPostId: null,
            errorMessage: null,
            retryCount: 0,
            createdAt: new Date(),
            updatedAt: new Date()
          };

          mockPostItemRepository.create.mockResolvedValueOnce(mockPostItem);
          // Mock findById to be called twice: once in processPostForAutomation, once in transitionStatus
          mockPostItemRepository.findById.mockResolvedValueOnce(mockPostItem);
          mockPostItemRepository.findById.mockResolvedValueOnce(mockPostItem);
          
          // Mock status update to PENDING_REVIEW
          const pendingPost = { ...mockPostItem, status: PostStatus.PENDING_REVIEW };
          mockPostItemRepository.updateStatus.mockResolvedValueOnce(pendingPost);

          // Create post item
          const createdPost = await postLifecycleService.createPostItem(
            designShot,
            postData.caption,
            postData.hashtags,
            postData.score
          );

          // Process for automation
          const result = await postLifecycleService.processPostForAutomation(createdPost.id);

          // Verify review mode behavior: DRAFT → PENDING_REVIEW (requires human approval)
          expect(result.previousStatus).toBe(PostStatus.DRAFT);
          expect(result.postItem.status).toBe(PostStatus.PENDING_REVIEW);
          
          results.push({ designShot, expectedStatus: PostStatus.PENDING_REVIEW });
        }

        // Verify all posts were processed consistently in review mode
        expect(results.every(r => r.expectedStatus === PostStatus.PENDING_REVIEW)).toBe(true);
        
        return true;
      }
    ), { numRuns: 10 });
  });

  test('Mode switching affects only new posts, not existing ones', async () => {
    await fc.assert(fc.asyncProperty(
      automationModeArb,
      automationModeArb,
      fc.integer({ min: 0, max: 10 }),
      async (initialMode, newMode, draftPostCount) => {
        // Property: Mode switching should only affect new posts, existing posts maintain their status
        
        // Clear mocks for this iteration
        jest.clearAllMocks();
        
        // Set up initial mode
        mockSystemConfigRepository.getAutomationMode.mockResolvedValueOnce(initialMode);
        
        if (initialMode !== newMode) {
          // Only set up these mocks if mode will actually change
          mockSystemConfigRepository.setAutomationMode.mockResolvedValueOnce({
            key: 'automation.mode',
            value: { mode: newMode },
            updatedAt: new Date()
          });
          mockPostItemRepository.countByStatus.mockResolvedValueOnce(draftPostCount);
        }

        // Switch mode
        const result = await automationModeService.switchMode(newMode);

        // Verify mode transition result
        expect(result.previousMode).toBe(initialMode);
        expect(result.newMode).toBe(newMode);
        expect(result.timestamp).toBeInstanceOf(Date);

        // Verify that only draft posts are considered "affected"
        // (existing posts in other statuses are not affected by mode changes)
        if (initialMode !== newMode) {
          expect(mockSystemConfigRepository.setAutomationMode).toHaveBeenCalledWith(newMode);
          expect(mockPostItemRepository.countByStatus).toHaveBeenCalledWith(PostStatus.DRAFT);
          expect(result.affectedNewPosts).toBe(draftPostCount);
        } else {
          // If mode is the same, no change should occur and affected posts should be 0
          expect(mockSystemConfigRepository.setAutomationMode).not.toHaveBeenCalled();
          expect(mockPostItemRepository.countByStatus).not.toHaveBeenCalled();
          expect(result.affectedNewPosts).toBe(0);
        }

        return true;
      }
    ), { numRuns: 15 });
  });

  test('Mode behavior consistency across multiple post processing cycles', async () => {
    await fc.assert(fc.asyncProperty(
      automationModeArb,
      fc.array(fc.tuple(designShotArb, postItemDataArb), { minLength: 2, maxLength: 4 }),
      async (mode, postDataArray) => {
        // Property: The same automation mode should produce consistent behavior across multiple posts
        
        // Clear mocks for this iteration
        jest.clearAllMocks();
        
        // Set up consistent mode
        mockSystemConfigRepository.getAutomationMode.mockResolvedValue(mode);
        
        const expectedStatus = mode === 'automatic' ? PostStatus.SCHEDULED : PostStatus.PENDING_REVIEW;
        const actualStatuses: PostStatus[] = [];
        
        for (const [designShot, postData] of postDataArray) {
          // Mock post creation and processing
          const mockPostItem = {
            id: 'post-' + Math.random().toString(36).substr(2, 9),
            designShotId: designShot.id,
            status: PostStatus.DRAFT,
            score: postData.score,
            caption: postData.caption,
            hashtags: postData.hashtags,
            localImagePath: null,
            scheduledAt: null,
            publishedAt: null,
            instagramPostId: null,
            errorMessage: null,
            retryCount: 0,
            createdAt: new Date(),
            updatedAt: new Date()
          };

          mockPostItemRepository.create.mockResolvedValueOnce(mockPostItem);
          // Mock findById to be called twice: once in processPostForAutomation, once in transitionStatus
          mockPostItemRepository.findById.mockResolvedValueOnce(mockPostItem);
          mockPostItemRepository.findById.mockResolvedValueOnce(mockPostItem);
          
          // Mock status update based on mode
          const processedPost = { ...mockPostItem, status: expectedStatus };
          mockPostItemRepository.updateStatus.mockResolvedValueOnce(processedPost);

          // Create and process post
          const createdPost = await postLifecycleService.createPostItem(
            designShot,
            postData.caption,
            postData.hashtags,
            postData.score
          );

          const result = await postLifecycleService.processPostForAutomation(createdPost.id);
          actualStatuses.push(result.postItem.status);
        }

        // Verify all posts were processed consistently according to the mode
        expect(actualStatuses.every(status => status === expectedStatus)).toBe(true);
        
        // Verify the expected behavior based on mode
        if (mode === 'automatic') {
          expect(actualStatuses.every(status => status === PostStatus.SCHEDULED)).toBe(true);
        } else {
          expect(actualStatuses.every(status => status === PostStatus.PENDING_REVIEW)).toBe(true);
        }

        return true;
      }
    ), { numRuns: 12 });
  });

  test('Mode validation and configuration consistency', async () => {
    await fc.assert(fc.asyncProperty(
      automationModeArb,
      fc.record({
        engagementThreshold: fc.integer({ min: 1, max: 10000 }),
        maxPostsPerDay: fc.integer({ min: 1, max: 50 }),
        minSpacingHours: fc.integer({ min: 1, max: 24 }),
        postingWindows: fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 20 }),
            end: fc.integer({ min: 3, max: 23 })
          }).filter(window => window.start < window.end),
          { minLength: 1, maxLength: 2 }
        ).map(windows => {
          // Ensure no overlapping windows by sorting and spacing them out
          const sortedWindows = windows.sort((a, b) => a.start - b.start);
          const nonOverlappingWindows = [];
          let lastEnd = -1;
          
          for (const window of sortedWindows) {
            if (window.start > lastEnd) {
              nonOverlappingWindows.push(window);
              lastEnd = window.end;
            }
          }
          
          return nonOverlappingWindows.length > 0 ? nonOverlappingWindows : [{ start: 9, end: 11 }];
        })
      }),
      async (mode, config) => {
        // Property: Mode configuration updates should maintain consistency
        
        // Clear mocks for this iteration
        jest.clearAllMocks();
        
        // Mock current configuration retrieval
        mockSystemConfigRepository.getAutomationMode.mockResolvedValue(mode);
        mockSystemConfigRepository.getEngagementThreshold.mockResolvedValue(config.engagementThreshold);
        mockSystemConfigRepository.getMaxPostsPerDay.mockResolvedValue(config.maxPostsPerDay);
        mockSystemConfigRepository.getMinSpacingHours.mockResolvedValue(config.minSpacingHours);
        mockSystemConfigRepository.getPostingWindows.mockResolvedValue(config.postingWindows);

        // Mock configuration updates
        mockSystemConfigRepository.setAutomationMode.mockResolvedValue({
          key: 'automation.mode',
          value: { mode },
          updatedAt: new Date()
        });
        mockSystemConfigRepository.setEngagementThreshold.mockResolvedValue({
          key: 'automation.engagementThreshold',
          value: { threshold: config.engagementThreshold },
          updatedAt: new Date()
        });
        mockSystemConfigRepository.setMaxPostsPerDay.mockResolvedValue({
          key: 'automation.maxPostsPerDay',
          value: { maxPosts: config.maxPostsPerDay },
          updatedAt: new Date()
        });
        mockSystemConfigRepository.setMinSpacingHours.mockResolvedValue({
          key: 'automation.minSpacingHours',
          value: { minSpacing: config.minSpacingHours },
          updatedAt: new Date()
        });
        mockSystemConfigRepository.setPostingWindows.mockResolvedValue({
          key: 'automation.postingWindows',
          value: { windows: config.postingWindows },
          updatedAt: new Date()
        });

        // Update configuration
        const updatedConfig = await automationModeService.updateConfig({
          mode,
          ...config
        });

        // Verify configuration consistency
        expect(updatedConfig.mode).toBe(mode);
        expect(updatedConfig.engagementThreshold).toBe(config.engagementThreshold);
        expect(updatedConfig.maxPostsPerDay).toBe(config.maxPostsPerDay);
        expect(updatedConfig.minSpacingHours).toBe(config.minSpacingHours);
        expect(updatedConfig.postingWindows).toEqual(config.postingWindows);

        // Verify posting windows validation doesn't throw for valid windows
        expect(() => {
          automationModeService.validatePostingWindows(config.postingWindows);
        }).not.toThrow();

        return true;
      }
    ), { numRuns: 10 });
  });

  test('Pending review timeout behavior is consistent regardless of mode', async () => {
    await fc.assert(fc.asyncProperty(
      automationModeArb,
      fc.array(
        fc.record({
          id: fc.uuid(),
          createdAt: fc.date({ min: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), max: new Date() }),
          caption: fc.string({ minLength: 10, maxLength: 100 })
        }),
        { minLength: 0, maxLength: 5 }
      ),
      async (mode, overduePostsData) => {
        // Property: Pending review alerts should work consistently regardless of current mode
        
        // Clear mocks for this iteration
        jest.clearAllMocks();
        
        mockSystemConfigRepository.getAutomationMode.mockResolvedValue(mode);
        
        // Mock overdue posts
        const mockOverduePosts = overduePostsData.map(data => ({
          id: data.id,
          designShotId: 'design-' + data.id,
          status: PostStatus.PENDING_REVIEW,
          score: 100,
          caption: data.caption,
          hashtags: [],
          localImagePath: null,
          scheduledAt: null,
          publishedAt: null,
          instagramPostId: null,
          errorMessage: null,
          retryCount: 0,
          createdAt: data.createdAt,
          updatedAt: data.createdAt
        }));

        mockPostItemRepository.findPendingReviewOlderThan.mockResolvedValue(mockOverduePosts);

        // Get pending review alerts
        const alerts = await automationModeService.getPendingReviewAlerts();

        // Verify alerts are generated consistently
        expect(alerts).toHaveLength(overduePostsData.length);
        
        for (let i = 0; i < alerts.length; i++) {
          const alert = alerts[i];
          const originalData = overduePostsData[i];
          
          expect(alert).toBeDefined();
          expect(alert!.postId).toBe(originalData!.id);
          expect(alert!.createdAt).toEqual(originalData!.createdAt);
          expect(alert!.hoursOverdue).toBeGreaterThanOrEqual(0);
          expect(typeof alert!.title).toBe('string');
        }

        return true;
      }
    ), { numRuns: 8 });
  });
});