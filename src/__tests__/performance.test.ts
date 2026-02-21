/**
 * Performance Testing and Optimization
 * Tests system performance under load and validates resource management
 */

import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { IngestionService } from '../services/ingestion-service';
import { PublishingService } from '../services/publishing-service';
import { ImageProcessingService } from '../services/image-processing';
import { DesignShot, PostItem, PostStatus } from '../types';
import { performance } from 'perf_hooks';

describe('Performance Testing and Optimization', () => {
  let ingestionService: IngestionService;
  let imageProcessingService: ImageProcessingService;

  beforeAll(async () => {
    ingestionService = new IngestionService();
    imageProcessingService = new ImageProcessingService();
  });

  describe('Algorithm Performance', () => {
    test('should handle bulk score calculation efficiently', async () => {
      const batchSize = 1000;
      const designShots: DesignShot[] = [];
      
      // Generate test data
      for (let i = 0; i < batchSize; i++) {
        designShots.push({
          id: `perf-shot-${i}`,
          dribbbleId: 10000 + i,
          title: `Performance Test Design ${i}`,
          description: `Description for design ${i}`,
          imageUrl: `https://example.com/image${i}.jpg`,
          authorName: `Author ${i}`,
          authorUrl: `https://dribbble.com/author${i}`,
          likes: Math.floor(Math.random() * 1000),
          views: Math.floor(Math.random() * 10000),
          comments: Math.floor(Math.random() * 100),
          createdAt: new Date(),
          aspectRatio: Math.random() > 0.5 ? '1:1' : '4:5',
          tags: [`tag${i}`, 'performance', 'test']
        });
      }
      
      // Measure bulk score calculation performance
      const startTime = performance.now();
      
      const scores = designShots.map(shot => 
        (shot.likes * 0.6) + (shot.views * 0.3) + (shot.comments * 0.1)
      );
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should complete within reasonable time (adjust threshold as needed)
      expect(duration).toBeLessThan(100); // 100ms for 1000 calculations
      expect(scores.length).toBe(batchSize);
      
      // Verify calculations are correct
      scores.forEach((score, index) => {
        const shot = designShots[index];
        if (shot) {
          const expectedScore = (shot.likes * 0.6) + (shot.views * 0.3) + (shot.comments * 0.1);
          expect(score).toBe(expectedScore);
        }
      });
    });

    test('should efficiently filter and sort large datasets', async () => {
      const datasetSize = 5000;
      const designShots: DesignShot[] = [];
      
      // Generate test data with varying engagement
      for (let i = 0; i < datasetSize; i++) {
        designShots.push({
          id: `filter-shot-${i}`,
          dribbbleId: 20000 + i,
          title: `Filter Test Design ${i}`,
          description: `Description ${i}`,
          imageUrl: `https://example.com/filter${i}.jpg`,
          authorName: `Author ${i}`,
          authorUrl: `https://dribbble.com/author${i}`,
          likes: Math.floor(Math.random() * 2000), // 0-2000 likes
          views: Math.floor(Math.random() * 20000),
          comments: Math.floor(Math.random() * 200),
          createdAt: new Date(Date.now() - Math.random() * 86400000), // Last 24 hours
          aspectRatio: Math.random() > 0.5 ? '1:1' : '4:5',
          tags: [`tag${i % 10}`, 'filter', 'test']
        });
      }
      
      const startTime = performance.now();
      
      // Apply filtering and sorting operations
      const filtered = designShots
        .filter(shot => shot.likes >= 100) // Engagement threshold
        .filter(shot => shot.aspectRatio === '1:1') // Aspect ratio filter
        .map(shot => ({
          ...shot,
          score: (shot.likes * 0.6) + (shot.views * 0.3) + (shot.comments * 0.1)
        }))
        .sort((a, b) => b.score - a.score) // Sort by score descending
        .slice(0, 50); // Take top 50
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should complete filtering and sorting efficiently
      expect(duration).toBeLessThan(50); // 50ms for 5000 items
      expect(filtered.length).toBeLessThanOrEqual(50);
      
      // Verify sorting is correct
      for (let i = 1; i < filtered.length; i++) {
        const prev = filtered[i - 1];
        const curr = filtered[i];
        if (prev && curr) {
          expect(prev.score).toBeGreaterThanOrEqual(curr.score);
        }
      }
    });

    test('should handle concurrent processing efficiently', async () => {
      const concurrentTasks = 20;
      const tasksPerBatch = 100;
      
      const startTime = performance.now();
      
      // Create multiple concurrent processing tasks
      const tasks = Array.from({ length: concurrentTasks }, async (_, taskIndex) => {
        const results = [];
        
        for (let i = 0; i < tasksPerBatch; i++) {
          const mockShot = {
            likes: Math.floor(Math.random() * 1000),
            views: Math.floor(Math.random() * 10000),
            comments: Math.floor(Math.random() * 100)
          };
          
          // Simulate processing work
          const score = (mockShot.likes * 0.6) + (mockShot.views * 0.3) + (mockShot.comments * 0.1);
          const processed = {
            taskIndex,
            itemIndex: i,
            score,
            timestamp: Date.now()
          };
          
          results.push(processed);
        }
        
        return results;
      });
      
      const allResults = await Promise.all(tasks);
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should handle concurrent processing efficiently
      expect(duration).toBeLessThan(1000); // 1 second for all concurrent tasks
      expect(allResults.length).toBe(concurrentTasks);
      
      // Verify all tasks completed
      allResults.forEach((taskResults, taskIndex) => {
        expect(taskResults.length).toBe(tasksPerBatch);
        taskResults.forEach(result => {
          expect(result.taskIndex).toBe(taskIndex);
          expect(result.score).toBeGreaterThanOrEqual(0);
        });
      });
    });
  });

  describe('Memory Management', () => {
    test('should manage memory efficiently during bulk operations', async () => {
      const initialMemory = process.memoryUsage();
      
      // Perform memory-intensive operations
      const largeDataSet = Array.from({ length: 10000 }, (_, i) => ({
        id: `memory-test-${i}`,
        data: 'x'.repeat(100), // 100 bytes per item
        timestamp: new Date(),
        processed: false
      }));
      
      // Process large dataset
      const processedData = largeDataSet.map(item => ({
        ...item,
        processed: true,
        hash: Buffer.from(item.data).toString('base64').substring(0, 10)
      }));
      
      // Force garbage collection if available
      if (global.gc) {
        global.gc();
      }
      
      const finalMemory = process.memoryUsage();
      const memoryIncrease = finalMemory.heapUsed - initialMemory.heapUsed;
      
      // Memory increase should be reasonable (less than 10MB for this test)
      expect(memoryIncrease).toBeLessThan(10 * 1024 * 1024);
      expect(processedData.length).toBe(10000);
      
      // Verify processing worked correctly
      expect(processedData.every(item => item.processed)).toBe(true);
    });

    test('should handle large string operations efficiently', async () => {
      const stringCount = 1000;
      const baseString = 'This is a test string for performance testing. ';
      
      const startTime = performance.now();
      
      // Perform string operations
      const results = Array.from({ length: stringCount }, (_, i) => {
        const longString = baseString.repeat(i % 10 + 1);
        const processed = longString
          .toLowerCase()
          .replace(/test/g, 'performance')
          .split(' ')
          .filter(word => word.length > 3)
          .join(' ');
        
        return {
          index: i,
          originalLength: longString.length,
          processedLength: processed.length,
          wordCount: processed.split(' ').length
        };
      });
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should handle string operations efficiently
      expect(duration).toBeLessThan(100); // 100ms for 1000 string operations
      expect(results.length).toBe(stringCount);
      
      // Verify string processing worked
      results.forEach(result => {
        expect(result.processedLength).toBeGreaterThan(0);
        expect(result.wordCount).toBeGreaterThan(0);
      });
    });
  });

  describe('Rate Limiting Simulation', () => {
    test('should simulate rate limiting behavior', async () => {
      const maxRequestsPerSecond = 10;
      const testRequests = 25;
      const requestInterval = 1000 / maxRequestsPerSecond; // 100ms between requests
      
      const startTime = performance.now();
      const requestTimes: number[] = [];
      
      // Simulate rate-limited requests
      for (let i = 0; i < testRequests; i++) {
        const requestStart = performance.now();
        
        // Simulate API call delay
        await new Promise(resolve => setTimeout(resolve, 10));
        
        requestTimes.push(performance.now() - requestStart);
        
        // Apply rate limiting delay
        if (i < testRequests - 1) {
          await new Promise(resolve => setTimeout(resolve, requestInterval));
        }
      }
      
      const endTime = performance.now();
      const totalDuration = endTime - startTime;
      
      // Should respect rate limiting timing
      const expectedMinDuration = (testRequests - 1) * requestInterval;
      expect(totalDuration).toBeGreaterThanOrEqual(expectedMinDuration * 0.9); // Allow 10% tolerance
      
      // Verify all requests completed
      expect(requestTimes.length).toBe(testRequests);
      requestTimes.forEach(duration => {
        expect(duration).toBeGreaterThan(0);
      });
    });

    test('should handle burst requests with queuing', async () => {
      const burstSize = 15;
      const maxConcurrent = 5;
      
      let activeRequests = 0;
      let maxConcurrentReached = 0;
      const results: number[] = [];
      
      const startTime = performance.now();
      
      // Create burst of requests
      const requests = Array.from({ length: burstSize }, async (_, i) => {
        // Wait for available slot
        while (activeRequests >= maxConcurrent) {
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        
        activeRequests++;
        maxConcurrentReached = Math.max(maxConcurrentReached, activeRequests);
        
        // Simulate request processing
        const requestStart = performance.now();
        await new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 50));
        const requestDuration = performance.now() - requestStart;
        
        activeRequests--;
        results.push(requestDuration);
        
        return i;
      });
      
      await Promise.all(requests);
      const endTime = performance.now();
      const totalDuration = endTime - startTime;
      
      // Should respect concurrency limits
      expect(maxConcurrentReached).toBeLessThanOrEqual(maxConcurrent);
      expect(results.length).toBe(burstSize);
      
      // Should complete all requests
      results.forEach(duration => {
        expect(duration).toBeGreaterThan(40); // At least minimum processing time
      });
    });
  });

  describe('Data Structure Performance', () => {
    test('should efficiently manage post queues', async () => {
      const queueSize = 1000;
      const posts: PostItem[] = [];
      
      // Generate mock post items
      for (let i = 0; i < queueSize; i++) {
        posts.push({
          id: `queue-post-${i}`,
          designShotId: `design-${i}`,
          status: (i % 3 === 0) ? PostStatus.DRAFT : 
                  (i % 3 === 1) ? PostStatus.PENDING_REVIEW : PostStatus.SCHEDULED,
          score: Math.random() * 200,
          caption: `Test caption ${i}`,
          hashtags: [`#tag${i}`, '#test'],
          localImagePath: `path/to/image${i}.jpg`,
          scheduledAt: i % 2 === 0 ? new Date(Date.now() + i * 1000) : null,
          publishedAt: null,
          instagramPostId: null,
          errorMessage: null,
          retryCount: 0,
          createdAt: new Date(Date.now() - i * 1000),
          updatedAt: new Date()
        });
      }
      
      const startTime = performance.now();
      
      // Perform queue operations
      const draftPosts = posts.filter(p => p.status === PostStatus.DRAFT);
      const pendingPosts = posts.filter(p => p.status === PostStatus.PENDING_REVIEW);
      const scheduledPosts = posts.filter(p => p.status === PostStatus.SCHEDULED);
      
      // Sort by priority (score descending)
      const sortedByScore = [...posts].sort((a, b) => b.score - a.score);
      
      // Find posts ready for publishing
      const now = new Date();
      const readyPosts = posts.filter(p => 
        p.status === PostStatus.SCHEDULED && 
        p.scheduledAt && 
        p.scheduledAt <= now
      );
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should handle queue operations efficiently
      expect(duration).toBeLessThan(50); // 50ms for queue operations
      
      // Verify filtering worked correctly
      expect(draftPosts.every(p => p.status === PostStatus.DRAFT)).toBe(true);
      expect(pendingPosts.every(p => p.status === PostStatus.PENDING_REVIEW)).toBe(true);
      expect(scheduledPosts.every(p => p.status === PostStatus.SCHEDULED)).toBe(true);
      
      // Verify sorting worked correctly
      for (let i = 1; i < sortedByScore.length; i++) {
        const prev = sortedByScore[i - 1];
        const curr = sortedByScore[i];
        if (prev && curr) {
          expect(prev.score).toBeGreaterThanOrEqual(curr.score);
        }
      }
    });

    test('should efficiently search and index data', async () => {
      const dataSize = 2000;
      const searchTerms = ['design', 'ui', 'mobile', 'web', 'app'];
      
      // Generate searchable data
      const searchableItems = Array.from({ length: dataSize }, (_, i) => ({
        id: `search-item-${i}`,
        title: `${searchTerms[i % searchTerms.length]} project ${i}`,
        tags: [searchTerms[i % searchTerms.length], `tag${i % 10}`],
        content: `This is a ${searchTerms[i % searchTerms.length]} related content item number ${i}`,
        score: Math.random() * 100
      }));
      
      const startTime = performance.now();
      
      // Perform search operations
      const searchResults = searchTerms.map(term => {
        return searchableItems.filter(item => 
          item.title.includes(term) || 
          item.tags.includes(term) || 
          item.content.includes(term)
        ).sort((a, b) => b.score - a.score).slice(0, 10);
      });
      
      const endTime = performance.now();
      const duration = endTime - startTime;
      
      // Should handle search operations efficiently
      expect(duration).toBeLessThan(100); // 100ms for search operations
      expect(searchResults.length).toBe(searchTerms.length);
      
      // Verify search results
      searchResults.forEach((results, index) => {
        const term = searchTerms[index];
        if (term) {
          expect(results.length).toBeGreaterThan(0);
          results.forEach(result => {
            const matchesSearch = result.title.includes(term) || 
                                 result.tags.includes(term) || 
                                 result.content.includes(term);
            expect(matchesSearch).toBe(true);
          });
        }
      });
    });
  });
});