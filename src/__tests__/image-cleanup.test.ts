import { promises as fs, existsSync, mkdirSync, writeFileSync, statSync } from 'fs';
import { join } from 'path';
import { ImageCleanupService } from '../services/image-cleanup';
import { processCleanupJob } from '../services/cleanup-processor';
import { Job } from 'bullmq';

describe('Image Cleanup Service', () => {
  const testStoragePath = './test-storage-cleanup';
  const testImagesPath = join(testStoragePath, 'images');
  let cleanupService: ImageCleanupService;

  beforeEach(async () => {
    // Clean up any existing test directory
    if (existsSync(testStoragePath)) {
      await fs.rm(testStoragePath, { recursive: true, force: true });
    }
    
    // Create fresh test directory structure
    mkdirSync(testImagesPath, { recursive: true });
    cleanupService = new ImageCleanupService(testStoragePath, 30);
  });

  afterEach(async () => {
    // Clean up test directory
    if (existsSync(testStoragePath)) {
      await fs.rm(testStoragePath, { recursive: true, force: true });
    }
  });

  describe('cleanupOldImages', () => {
    test('should remove files older than retention period', async () => {
      // Create test files with different ages
      const now = new Date();
      const oldDate = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000); // 35 days ago
      const recentDate = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000); // 10 days ago

      // Create directory structure: YYYY/MM/DD
      const oldDir = join(testImagesPath, '2024', '01', '15');
      const recentDir = join(testImagesPath, '2024', '02', '20');
      
      mkdirSync(oldDir, { recursive: true });
      mkdirSync(recentDir, { recursive: true });

      // Create old file
      const oldFilePath = join(oldDir, 'old_image.jpg');
      writeFileSync(oldFilePath, 'old image data');
      
      // Create recent file
      const recentFilePath = join(recentDir, 'recent_image.jpg');
      writeFileSync(recentFilePath, 'recent image data');

      // Manually set file modification times
      await fs.utimes(oldFilePath, oldDate, oldDate);
      await fs.utimes(recentFilePath, recentDate, recentDate);

      // Run cleanup
      const result = await cleanupService.cleanupOldImages();

      // Verify old file was removed
      expect(existsSync(oldFilePath)).toBe(false);
      
      // Verify recent file was preserved
      expect(existsSync(recentFilePath)).toBe(true);
      
      // Verify result statistics
      expect(result.filesRemoved).toBe(1);
      expect(result.bytesFreed).toBeGreaterThan(0);
      expect(result.errors).toHaveLength(0);
    });

    test('should remove empty directories after cleanup', async () => {
      // Create nested directory structure with old file
      const oldDir = join(testImagesPath, '2024', '01', '15');
      mkdirSync(oldDir, { recursive: true });

      const oldFilePath = join(oldDir, 'old_image.jpg');
      writeFileSync(oldFilePath, 'old image data');

      // Set old modification time
      const oldDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
      await fs.utimes(oldFilePath, oldDate, oldDate);

      // Run cleanup
      const result = await cleanupService.cleanupOldImages();

      // Verify file was removed
      expect(existsSync(oldFilePath)).toBe(false);
      
      // Verify empty directories were removed
      expect(existsSync(oldDir)).toBe(false);
      expect(result.directoriesRemoved).toBeGreaterThan(0);
    });

    test('should handle non-existent images directory gracefully', async () => {
      // Remove images directory
      await fs.rm(testImagesPath, { recursive: true, force: true });

      const result = await cleanupService.cleanupOldImages();

      expect(result.filesRemoved).toBe(0);
      expect(result.bytesFreed).toBe(0);
      expect(result.directoriesRemoved).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    test('should handle file access errors gracefully', async () => {
      // Create a file
      const testDir = join(testImagesPath, '2024', '01', '15');
      mkdirSync(testDir, { recursive: true });
      
      const testFilePath = join(testDir, 'test_image.jpg');
      writeFileSync(testFilePath, 'test data');

      // Set old modification time
      const oldDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
      await fs.utimes(testFilePath, oldDate, oldDate);

      // Mock fs.unlink to throw an error
      const originalUnlink = fs.unlink;
      const mockUnlink = jest.fn().mockRejectedValue(new Error('Permission denied'));
      (fs as any).unlink = mockUnlink;

      try {
        const result = await cleanupService.cleanupOldImages();

        // Should continue despite errors
        expect(result.filesRemoved).toBe(0);
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain('Permission denied');
      } finally {
        // Restore original function
        (fs as any).unlink = originalUnlink;
      }
    });
  });

  describe('getStorageStats', () => {
    test('should calculate correct storage statistics', async () => {
      // Create test files with known sizes
      const testDir = join(testImagesPath, '2024', '02', '20');
      mkdirSync(testDir, { recursive: true });

      const file1Path = join(testDir, 'image1.jpg');
      const file2Path = join(testDir, 'image2.jpg');
      
      const file1Data = 'image data 1';
      const file2Data = 'image data 2 with more content';
      
      writeFileSync(file1Path, file1Data);
      writeFileSync(file2Path, file2Data);

      const stats = await cleanupService.getStorageStats();

      expect(stats.totalFiles).toBe(2);
      expect(stats.totalSizeBytes).toBe(file1Data.length + file2Data.length);
      expect(stats.directoriesScanned).toBeGreaterThan(0);
      expect(stats.oldestFileDate).not.toBeNull();
      expect(stats.newestFileDate).not.toBeNull();
      
      // Check that dates are valid Date objects
      if (stats.oldestFileDate && stats.newestFileDate) {
        expect(stats.oldestFileDate.getTime()).toBeGreaterThan(0);
        expect(stats.newestFileDate.getTime()).toBeGreaterThan(0);
        expect(stats.oldestFileDate.getTime()).toBeLessThanOrEqual(stats.newestFileDate.getTime());
      }
    });

    test('should handle empty storage directory', async () => {
      const stats = await cleanupService.getStorageStats();

      expect(stats.totalFiles).toBe(0);
      expect(stats.totalSizeBytes).toBe(0);
      expect(stats.directoriesScanned).toBeGreaterThanOrEqual(0);
      expect(stats.oldestFileDate).toBeNull();
      expect(stats.newestFileDate).toBeNull();
    });

    test('should handle non-existent images directory', async () => {
      // Remove images directory
      await fs.rm(testImagesPath, { recursive: true, force: true });

      const stats = await cleanupService.getStorageStats();

      expect(stats.totalFiles).toBe(0);
      expect(stats.totalSizeBytes).toBe(0);
      expect(stats.directoriesScanned).toBe(0);
      expect(stats.oldestFileDate).toBeNull();
      expect(stats.newestFileDate).toBeNull();
    });
  });

  describe('checkStorageAlerts', () => {
    test('should not throw errors when checking alerts', async () => {
      // Create some test files
      const testDir = join(testImagesPath, '2024', '02', '20');
      mkdirSync(testDir, { recursive: true });
      writeFileSync(join(testDir, 'test.jpg'), 'test data');

      // Should not throw
      await expect(cleanupService.checkStorageAlerts()).resolves.not.toThrow();
    });

    test('should handle empty storage when checking alerts', async () => {
      // Should not throw even with empty storage
      await expect(cleanupService.checkStorageAlerts()).resolves.not.toThrow();
    });
  });
});

describe('Cleanup Job Processor', () => {
  const testStoragePath = './test-storage-processor';
  
  beforeEach(async () => {
    // Clean up any existing test directory
    if (existsSync(testStoragePath)) {
      await fs.rm(testStoragePath, { recursive: true, force: true });
    }
  });

  afterEach(async () => {
    // Clean up test directory
    if (existsSync(testStoragePath)) {
      await fs.rm(testStoragePath, { recursive: true, force: true });
    }
  });

  test('should process image-cleanup job successfully', async () => {
    const mockJob = {
      id: 'test-job-1',
      data: { type: 'image-cleanup' as const }
    } as Job<any>;

    // Should not throw
    await expect(processCleanupJob(mockJob)).resolves.not.toThrow();
  });

  test('should process storage-monitoring job successfully', async () => {
    const mockJob = {
      id: 'test-job-2',
      data: { type: 'storage-monitoring' as const }
    } as Job<any>;

    // Should not throw
    await expect(processCleanupJob(mockJob)).resolves.not.toThrow();
  });

  test('should handle unknown job type', async () => {
    const mockJob = {
      id: 'test-job-3',
      data: { type: 'unknown-type' as any }
    } as Job<any>;

    await expect(processCleanupJob(mockJob)).rejects.toThrow('Unknown cleanup job type: unknown-type');
  });

  test('should process image-cleanup job with custom retention days', async () => {
    const mockJob = {
      id: 'test-job-4',
      data: { 
        type: 'image-cleanup' as const,
        retentionDays: 15
      }
    } as Job<any>;

    // Should not throw
    await expect(processCleanupJob(mockJob)).resolves.not.toThrow();
  });
});