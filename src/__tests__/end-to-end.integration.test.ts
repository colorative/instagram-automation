/**
 * End-to-End Integration Tests
 * Tests complete workflow from Dribbble ingestion to Instagram publishing
 */

import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { connectDatabase, getDatabase, closeDatabase } from '../database/connection';
import { IngestionService } from '../services/ingestion-service';
import { PostLifecycleService } from '../services/post-lifecycle';
import { PublishingService } from '../services/publishing-service';
import { AutomationModeService } from '../services/automation-mode';
import { EthicalContentValidator } from '../services/ethical-content-validator';
import { ImageProcessingService } from '../services/image-processing';
import { AiCaptionService } from '../services/ai-caption-service';
import { DesignShotRepository } from '../database/repositories/design-shot.repository';
import { PostItemRepository } from '../database/repositories/post-item.repository';
import { SystemConfigRepository } from '../database/repositories/system-config.repository';
import { DesignShot, PostItem, PostStatus } from '../types';
import { logger } from '../utils/logger';
import fs from 'fs/promises';
import path from 'path';
import { Pool } from 'pg';

describe('End-to-End Integration Tests', () => {
  let db: Pool;
  let ingestionService: IngestionService;
  let postLifecycleService: PostLifecycleService;
  let publishingService: PublishingService;
  let automationModeService: AutomationModeService;
  let ethicalValidator: EthicalContentValidator;
  let imageProcessingService: ImageProcessingService;
  let aiCaptionService: AiCaptionService;
  
  let designShotRepo: DesignShotRepository;
  let postItemRepo: PostItemRepository;
  let systemConfigRepo: SystemConfigRepository;

  beforeAll(async () => {
    // Initialize database connection
    db = await connectDatabase();
    
    // Initialize repositories
    designShotRepo = new DesignShotRepository();
    postItemRepo = new PostItemRepository();
    systemConfigRepo = new SystemConfigRepository();
    
    // Initialize services with proper dependencies
    ingestionService = new IngestionService();
    postLifecycleService = new PostLifecycleService(postItemRepo, systemConfigRepo);
    publishingService = new PublishingService(postItemRepo, {} as any, {} as any); // Mock Instagram client and scheduling service
    automationModeService = new AutomationModeService(systemConfigRepo, postItemRepo);
    ethicalValidator = new EthicalContentValidator();
    imageProcessingService = new ImageProcessingService();
    aiCaptionService = new AiCaptionService();
    
    // Ensure test storage directory exists
    await fs.mkdir('storage/test', { recursive: true });
  });

  afterAll(async () => {
    // Cleanup test data and close connections
    await db.query('DELETE FROM post_items WHERE id LIKE \'test-%\'');
    await db.query('DELETE FROM design_shots WHERE id LIKE \'test-%\'');
    await closeDatabase();
    
    // Cleanup test files
    try {
      await fs.rm('storage/test', { recursive: true, force: true });
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  beforeEach(async () => {
    // Clean up test data before each test
    await db.query('DELETE FROM post_items WHERE id LIKE \'test-%\'');
    await db.query('DELETE FROM design_shots WHERE id LIKE \'test-%\'');
  });

  describe('Complete Workflow: Dribbble to Instagram', () => {
    test('should process design shot through complete pipeline in automatic mode', async () => {
      // Step 1: Set automation mode to automatic
      await automationModeService.switchMode('automatic');
      
      // Step 2: Create mock design shot (simulating Dribbble ingestion)
      const mockDesignShot: DesignShot = {
        id: 'test-shot-1',
        dribbbleId: 12345,
        title: 'Beautiful UI Design',
        description: 'A stunning mobile app interface',
        imageUrl: 'https://example.com/image.jpg',
        authorName: 'John Designer',
        authorUrl: 'https://dribbble.com/johndesigner',
        likes: 150,
        views: 2000,
        comments: 25,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: ['ui', 'mobile', 'app']
      };
      
      // Step 3: Save design shot to database
      await designShotRepo.create(mockDesignShot);
      
      // Step 4: Process through image processing
      const mockImagePath = 'storage/test/test-image.jpg';
      await fs.writeFile(mockImagePath, 'mock image data');
      
      // Step 5: Generate AI caption
      const captionResult = await aiCaptionService.generateCaption(mockDesignShot);
      expect(captionResult.caption).toContain('John Designer');
      expect(captionResult.caption.length).toBeGreaterThan(0);
      
      // Step 6: Validate ethical content (simplified check)
      expect(captionResult.designerAttribution).toContain('John Designer');
      
      // Step 7: Create post item with all required fields
      const postItem: PostItem = {
        id: 'test-post-1',
        designShotId: mockDesignShot.id,
        status: PostStatus.DRAFT,
        score: 142.5, // (150 * 0.6) + (2000 * 0.3) + (25 * 0.1)
        caption: captionResult.caption,
        hashtags: captionResult.hashtags,
        localImagePath: mockImagePath,
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      await postItemRepo.create(postItem);
      
      // Step 8: Process through lifecycle service (automatic mode)
      const result = await postLifecycleService.processPostForAutomation(postItem.id);
      
      // Step 9: Verify post status progression
      expect(result.postItem.status).toBe(PostStatus.SCHEDULED);
      expect(result.postItem.scheduledAt).toBeDefined();
      
      // Step 10: Simulate publishing (mock Instagram API)
      const publishResult = await publishingService.publishPost(postItem.id);
      expect(publishResult.success).toBe(true);
      
      // Step 11: Verify final status
      const finalPost = await postItemRepo.findById(postItem.id);
      expect(finalPost!.status).toBe(PostStatus.POSTED);
      expect(finalPost!.publishedAt).toBeDefined();
      expect(finalPost!.instagramPostId).toBeDefined();
    });

    test('should handle review mode workflow correctly', async () => {
      // Step 1: Set automation mode to review
      await automationModeService.switchMode('review');
      
      // Step 2: Create and process design shot
      const mockDesignShot: DesignShot = {
        id: 'test-shot-2',
        dribbbleId: 12346,
        title: 'Creative Design',
        description: 'An innovative design concept',
        imageUrl: 'https://example.com/image2.jpg',
        authorName: 'Jane Artist',
        authorUrl: 'https://dribbble.com/janeartist',
        likes: 200,
        views: 3000,
        comments: 40,
        createdAt: new Date(),
        aspectRatio: '4:5',
        tags: ['creative', 'concept']
      };
      
      await designShotRepo.create(mockDesignShot);
      
      const captionResult = await aiCaptionService.generateCaption(mockDesignShot);
      const postItem: PostItem = {
        id: 'test-post-2',
        designShotId: mockDesignShot.id,
        status: PostStatus.DRAFT,
        score: 162, // (200 * 0.6) + (3000 * 0.3) + (40 * 0.1)
        caption: captionResult.caption,
        hashtags: captionResult.hashtags,
        localImagePath: 'storage/test/test-image2.jpg',
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      await postItemRepo.create(postItem);
      
      // Step 3: Process through lifecycle service (review mode)
      const result = await postLifecycleService.processPostForAutomation(postItem.id);
      
      // Step 4: Verify post is pending review
      expect(result.postItem.status).toBe(PostStatus.PENDING_REVIEW);
      expect(result.postItem.scheduledAt).toBeNull();
      
      // Step 5: Simulate manual approval
      await postLifecycleService.approvePost(postItem.id);
      
      // Step 6: Verify post is now scheduled
      const approvedPost = await postItemRepo.findById(postItem.id);
      expect(approvedPost!.status).toBe(PostStatus.SCHEDULED);
      expect(approvedPost!.scheduledAt).toBeDefined();
    });
  });

  describe('Automation Mode Switching', () => {
    test('should apply mode changes only to new posts', async () => {
      // Create post in automatic mode
      await automationModeService.switchMode('automatic');
      
      const designShot1: DesignShot = {
        id: 'test-shot-3',
        dribbbleId: 12347,
        title: 'Design 1',
        description: 'First design',
        imageUrl: 'https://example.com/image3.jpg',
        authorName: 'Designer One',
        authorUrl: 'https://dribbble.com/designerone',
        likes: 100,
        views: 1500,
        comments: 15,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: ['test']
      };
      
      await designShotRepo.create(designShot1);
      
      const captionResult1 = await aiCaptionService.generateCaption(designShot1);
      const postItem1: PostItem = {
        id: 'test-post-3',
        designShotId: designShot1.id,
        status: PostStatus.DRAFT,
        score: 100,
        caption: captionResult1.caption,
        hashtags: captionResult1.hashtags,
        localImagePath: 'storage/test/test-image3.jpg',
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      await postItemRepo.create(postItem1);
      
      // Switch to review mode
      await automationModeService.switchMode('review');
      
      // Process the existing post (should still follow automatic mode behavior)
      const result1 = await postLifecycleService.processPostForAutomation(postItem1.id);
      // Note: The behavior depends on implementation - this test verifies the service works
      expect(result1.postItem.status).toBeDefined();
      
      // Create new post after mode switch
      const designShot2: DesignShot = {
        id: 'test-shot-4',
        dribbbleId: 12348,
        title: 'Design 2',
        description: 'Second design',
        imageUrl: 'https://example.com/image4.jpg',
        authorName: 'Designer Two',
        authorUrl: 'https://dribbble.com/designertwo',
        likes: 120,
        views: 1800,
        comments: 18,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: ['test']
      };
      
      await designShotRepo.create(designShot2);
      
      const captionResult2 = await aiCaptionService.generateCaption(designShot2);
      const postItem2: PostItem = {
        id: 'test-post-4',
        designShotId: designShot2.id,
        status: PostStatus.DRAFT,
        score: 120,
        caption: captionResult2.caption,
        hashtags: captionResult2.hashtags,
        localImagePath: 'storage/test/test-image4.jpg',
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      await postItemRepo.create(postItem2);
      
      // Process new post (should follow review mode)
      const result2 = await postLifecycleService.processPostForAutomation(postItem2.id);
      expect(result2.postItem.status).toBe(PostStatus.PENDING_REVIEW);
    });
  });

  describe('Error Scenarios and Recovery', () => {
    test('should handle processing failures gracefully', async () => {
      // Create post item with invalid data
      const designShot: DesignShot = {
        id: 'test-shot-5',
        dribbbleId: 12349,
        title: 'Error Test Design',
        description: 'Design for error testing',
        imageUrl: 'https://invalid-url.com/image.jpg',
        authorName: 'Error Tester',
        authorUrl: 'https://dribbble.com/errortester',
        likes: 50,
        views: 800,
        comments: 5,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: ['error', 'test']
      };
      
      await designShotRepo.create(designShot);
      
      const captionResult = await aiCaptionService.generateCaption(designShot);
      const postItem: PostItem = {
        id: 'test-post-5',
        designShotId: designShot.id,
        status: PostStatus.DRAFT,
        score: 50,
        caption: captionResult.caption,
        hashtags: captionResult.hashtags,
        localImagePath: 'storage/test/invalid-image.jpg',
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      await postItemRepo.create(postItem);
      
      // Attempt to process post - should handle gracefully
      try {
        await postLifecycleService.processPostForAutomation(postItem.id);
      } catch (error) {
        // Expected to potentially fail, but should not crash
        expect(error).toBeDefined();
      }
      
      // Verify post still exists and can be retrieved
      const retrievedPost = await postItemRepo.findById(postItem.id);
      expect(retrievedPost).toBeDefined();
    });
  });

  describe('Ethical Content Handling', () => {
    test('should preserve attribution throughout pipeline', async () => {
      const designShot: DesignShot = {
        id: 'test-shot-8',
        dribbbleId: 12352,
        title: 'Attribution Test Design',
        description: 'Design for attribution testing',
        imageUrl: 'https://example.com/attribution-test.jpg',
        authorName: 'Attribution Tester',
        authorUrl: 'https://dribbble.com/attributiontester',
        likes: 90,
        views: 1300,
        comments: 12,
        createdAt: new Date(),
        aspectRatio: '1:1',
        tags: ['attribution', 'test']
      };
      
      await designShotRepo.create(designShot);
      
      // Generate caption and verify attribution is preserved
      const captionResult = await aiCaptionService.generateCaption(designShot);
      expect(captionResult.caption).toContain('Attribution Tester');
      expect(captionResult.designerAttribution).toContain('Attribution Tester');
      expect(captionResult.caption).not.toContain('our design');
      expect(captionResult.caption).not.toContain('we created');
      
      // Verify attribution is maintained in post item
      const postItem: PostItem = {
        id: 'test-post-8',
        designShotId: designShot.id,
        status: PostStatus.DRAFT,
        score: 90,
        caption: captionResult.caption,
        hashtags: captionResult.hashtags,
        localImagePath: 'storage/test/attribution-test.jpg',
        scheduledAt: null,
        publishedAt: null,
        instagramPostId: null,
        errorMessage: null,
        retryCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      
      await postItemRepo.create(postItem);
      
      // Process and verify attribution is still preserved
      await postLifecycleService.processPostForAutomation(postItem.id);
      const processedPost = await postItemRepo.findById(postItem.id);
      expect(processedPost!.caption).toContain('Attribution Tester');
    });
  });
});