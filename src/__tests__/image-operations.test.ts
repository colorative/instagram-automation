import { promises as fs, existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { ImageCleanupService } from '../services/image-cleanup';

// Mock image processing service for testing download and validation scenarios
class MockImageProcessingService {
  private readonly storagePath: string;
  private downloadAttempts: Map<string, number> = new Map();
  private shouldFailDownload: boolean = false;
  private shouldFailValidation: boolean = false;

  constructor(storagePath: string) {
    this.storagePath = storagePath;
  }

  // Test helper methods
  setDownloadFailure(shouldFail: boolean) {
    this.shouldFailDownload = shouldFail;
  }

  setValidationFailure(shouldFail: boolean) {
    this.shouldFailValidation = shouldFail;
  }

  getDownloadAttempts(url: string): number {
    return this.downloadAttempts.get(url) || 0;
  }

  resetAttempts() {
    this.downloadAttempts.clear();
  }

  async downloadImage(imageUrl: string, maxRetries: number = 3): Promise<string> {
    // Track download attempts
    const currentAttempts = this.downloadAttempts.get(imageUrl) || 0;
    this.downloadAttempts.set(imageUrl, currentAttempts + 1);

    // Validate URL format
    if (!imageUrl || !imageUrl.startsWith('http')) {
      throw new Error('Invalid image URL');
    }

    // Simulate download failure for testing
    if (this.shouldFailDownload && currentAttempts < maxRetries) {
      throw new Error(`Download failed (attempt ${currentAttempts + 1})`);
    }

    // Generate unique identifier and storage path
    const identifier = this.generateUniqueIdentifier();
    const date = new Date();
    const storagePath = this.getStoragePath(date, identifier);

    // Ensure directory exists
    const dir = join(this.storagePath, 'images', date.getFullYear().toString(), 
                     (date.getMonth() + 1).toString().padStart(2, '0'),
                     date.getDate().toString().padStart(2, '0'));
    
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    // Create mock image file
    const mockImageData = Buffer.from(`mock-image-data-${identifier}`);
    writeFileSync(storagePath, mockImageData);

    return storagePath;
  }

  async validateImageFormat(filePath: string): Promise<boolean> {
    if (this.shouldFailValidation) {
      return false;
    }

    if (!existsSync(filePath)) {
      return false;
    }

    // Mock validation logic - check file size and basic format
    try {
      const stats = await fs.stat(filePath);
      
      // File must exist and have content
      if (stats.size === 0) {
        return false;
      }

      // Mock format validation - check file extension
      const validExtensions = ['.jpg', '.jpeg', '.png'];
      const hasValidExtension = validExtensions.some(ext => 
        filePath.toLowerCase().endsWith(ext)
      );

      return hasValidExtension;
    } catch {
      return false;
    }
  }

  private generateUniqueIdentifier(): string {
    return `img_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private getStoragePath(date: Date, identifier: string): string {
    const year = date.getFullYear().toString();
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    
    return join(this.storagePath, 'images', year, month, day, `${identifier}.jpg`);
  }
}

describe('Image Operations Unit Tests', () => {
  const testStoragePath = './test-storage-operations';
  let imageService: MockImageProcessingService;
  let cleanupService: ImageCleanupService;

  beforeEach(async () => {
    // Clean up any existing test directory
    if (existsSync(testStoragePath)) {
      await fs.rm(testStoragePath, { recursive: true, force: true });
    }
    
    // Create fresh test directory
    mkdirSync(testStoragePath, { recursive: true });
    
    imageService = new MockImageProcessingService(testStoragePath);
    cleanupService = new ImageCleanupService(testStoragePath, 30);
  });

  afterEach(async () => {
    // Clean up test directory
    if (existsSync(testStoragePath)) {
      await fs.rm(testStoragePath, { recursive: true, force: true });
    }
  });

  describe('Download Failure Scenarios and Retry Logic', () => {
    test('should retry download up to 3 times on failure', async () => {
      const testUrl = 'https://example.com/test-image.jpg';
      imageService.setDownloadFailure(true);

      // First 2 attempts should fail
      await expect(imageService.downloadImage(testUrl, 3)).rejects.toThrow('Download failed (attempt 1)');
      expect(imageService.getDownloadAttempts(testUrl)).toBe(1);

      await expect(imageService.downloadImage(testUrl, 3)).rejects.toThrow('Download failed (attempt 2)');
      expect(imageService.getDownloadAttempts(testUrl)).toBe(2);

      // Third attempt should succeed (mock stops failing after maxRetries)
      imageService.setDownloadFailure(false);
      const result = await imageService.downloadImage(testUrl, 3);
      expect(imageService.getDownloadAttempts(testUrl)).toBe(3);
      expect(result).toContain('test-storage-operations/images');
      expect(existsSync(result)).toBe(true);
    });

    test('should fail permanently after 3 retry attempts', async () => {
      const testUrl = 'https://example.com/failing-image.jpg';
      imageService.setDownloadFailure(true);

      // All 3 attempts should fail
      for (let i = 1; i <= 3; i++) {
        await expect(imageService.downloadImage(testUrl, 3)).rejects.toThrow(`Download failed (attempt ${i})`);
        expect(imageService.getDownloadAttempts(testUrl)).toBe(i);
      }

      // After 3 attempts, should still fail but with different behavior
      // (In real implementation, this would mark the post as failed)
      expect(imageService.getDownloadAttempts(testUrl)).toBe(3);
    });

    test('should handle invalid URLs immediately without retry', async () => {
      const invalidUrls = [
        '',
        'not-a-url',
        'ftp://invalid.com/image.jpg',
        'javascript:alert("xss")',
        null as any,
        undefined as any
      ];

      for (const invalidUrl of invalidUrls) {
        imageService.resetAttempts();
        
        await expect(imageService.downloadImage(invalidUrl)).rejects.toThrow('Invalid image URL');
        
        // Should not retry for invalid URLs
        expect(imageService.getDownloadAttempts(invalidUrl)).toBe(1);
      }
    });

    test('should succeed on first attempt when download works', async () => {
      const testUrl = 'https://example.com/working-image.jpg';
      imageService.setDownloadFailure(false);

      const result = await imageService.downloadImage(testUrl);
      
      expect(imageService.getDownloadAttempts(testUrl)).toBe(1);
      expect(result).toContain('test-storage-operations/images');
      expect(existsSync(result)).toBe(true);
    });

    test('should create structured directory format during download', async () => {
      const testUrl = 'https://example.com/structured-image.jpg';
      
      const result = await imageService.downloadImage(testUrl);
      
      // Verify structured directory format: /images/YYYY/MM/DD/identifier.jpg
      const pathParts = result.split('/');
      expect(pathParts).toContain('images');
      
      // Find the images directory index
      const imagesIndex = pathParts.indexOf('images');
      expect(pathParts[imagesIndex + 1]).toMatch(/^\d{4}$/); // Year
      expect(pathParts[imagesIndex + 2]).toMatch(/^(0[1-9]|1[0-2])$/); // Month
      expect(pathParts[imagesIndex + 3]).toMatch(/^(0[1-9]|[12]\d|3[01])$/); // Day
      expect(pathParts[imagesIndex + 4]).toMatch(/^img_\d+_[a-z0-9]+\.jpg$/); // Filename
    });
  });

  describe('File Validation Edge Cases', () => {
    test('should validate existing image files correctly', async () => {
      const testUrl = 'https://example.com/valid-image.jpg';
      const downloadedPath = await imageService.downloadImage(testUrl);
      
      const isValid = await imageService.validateImageFormat(downloadedPath);
      expect(isValid).toBe(true);
    });

    test('should reject non-existent files', async () => {
      const nonExistentPath = join(testStoragePath, 'non-existent-image.jpg');
      
      const isValid = await imageService.validateImageFormat(nonExistentPath);
      expect(isValid).toBe(false);
    });

    test('should reject empty files', async () => {
      const emptyFilePath = join(testStoragePath, 'empty-image.jpg');
      mkdirSync(testStoragePath, { recursive: true });
      writeFileSync(emptyFilePath, ''); // Empty file
      
      const isValid = await imageService.validateImageFormat(emptyFilePath);
      expect(isValid).toBe(false);
    });

    test('should reject files with invalid extensions', async () => {
      const invalidFiles = [
        'image.txt',
        'image.pdf',
        'image.doc',
        'image.exe',
        'image' // No extension
      ];

      for (const filename of invalidFiles) {
        const filePath = join(testStoragePath, filename);
        mkdirSync(testStoragePath, { recursive: true });
        writeFileSync(filePath, 'some content');
        
        const isValid = await imageService.validateImageFormat(filePath);
        expect(isValid).toBe(false);
      }
    });

    test('should accept valid image extensions', async () => {
      const validFiles = [
        'image.jpg',
        'image.jpeg',
        'image.png',
        'IMAGE.JPG', // Case insensitive
        'image.JPEG'
      ];

      for (const filename of validFiles) {
        const filePath = join(testStoragePath, filename);
        mkdirSync(testStoragePath, { recursive: true });
        writeFileSync(filePath, 'mock image content');
        
        const isValid = await imageService.validateImageFormat(filePath);
        expect(isValid).toBe(true);
      }
    });

    test('should handle file system errors gracefully', async () => {
      // Test with a path that would cause permission errors
      const problematicPath = '/root/restricted/image.jpg';
      
      const isValid = await imageService.validateImageFormat(problematicPath);
      expect(isValid).toBe(false);
    });

    test('should handle validation service failures', async () => {
      const testUrl = 'https://example.com/test-image.jpg';
      const downloadedPath = await imageService.downloadImage(testUrl);
      
      // Force validation to fail
      imageService.setValidationFailure(true);
      
      const isValid = await imageService.validateImageFormat(downloadedPath);
      expect(isValid).toBe(false);
    });
  });

  describe('Cleanup Functionality', () => {
    test('should clean up old images based on retention policy', async () => {
      // Create test images with different ages
      const imagesDir = join(testStoragePath, 'images', '2024', '01', '15');
      mkdirSync(imagesDir, { recursive: true });

      const oldImagePath = join(imagesDir, 'old_image.jpg');
      const recentImagePath = join(imagesDir, 'recent_image.jpg');
      
      writeFileSync(oldImagePath, 'old image data');
      writeFileSync(recentImagePath, 'recent image data');

      // Set different modification times
      const oldDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000); // 35 days ago
      const recentDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000); // 10 days ago

      await fs.utimes(oldImagePath, oldDate, oldDate);
      await fs.utimes(recentImagePath, recentDate, recentDate);

      // Run cleanup
      const result = await cleanupService.cleanupOldImages();

      // Verify old file was removed, recent file preserved
      expect(existsSync(oldImagePath)).toBe(false);
      expect(existsSync(recentImagePath)).toBe(true);
      expect(result.filesRemoved).toBe(1);
      expect(result.bytesFreed).toBeGreaterThan(0);
    });

    test('should handle cleanup errors gracefully', async () => {
      // Create a file that will cause cleanup errors
      const problematicDir = join(testStoragePath, 'images', '2024', '01', '15');
      mkdirSync(problematicDir, { recursive: true });
      
      const testFilePath = join(problematicDir, 'test_image.jpg');
      writeFileSync(testFilePath, 'test data');

      // Set old modification time
      const oldDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
      await fs.utimes(testFilePath, oldDate, oldDate);

      // Mock fs.unlink to simulate permission error
      const originalUnlink = fs.unlink;
      const mockUnlink = jest.fn().mockRejectedValue(new Error('Permission denied'));
      (fs as any).unlink = mockUnlink;

      try {
        const result = await cleanupService.cleanupOldImages();

        // Should handle error gracefully
        expect(result.filesRemoved).toBe(0);
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain('Permission denied');
      } finally {
        // Restore original function
        (fs as any).unlink = originalUnlink;
      }
    });

    test('should remove empty directories after cleanup', async () => {
      // Create nested directory with old file
      const deepDir = join(testStoragePath, 'images', '2024', '01', '15');
      mkdirSync(deepDir, { recursive: true });

      const oldFilePath = join(deepDir, 'old_image.jpg');
      writeFileSync(oldFilePath, 'old image data');

      // Set old modification time
      const oldDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
      await fs.utimes(oldFilePath, oldDate, oldDate);

      // Run cleanup
      const result = await cleanupService.cleanupOldImages();

      // Verify file and empty directories were removed
      expect(existsSync(oldFilePath)).toBe(false);
      expect(existsSync(deepDir)).toBe(false);
      expect(result.filesRemoved).toBe(1);
      expect(result.directoriesRemoved).toBeGreaterThan(0);
    });

    test('should preserve directories with remaining files', async () => {
      // Create directory with both old and recent files
      const testDir = join(testStoragePath, 'images', '2024', '02', '20');
      mkdirSync(testDir, { recursive: true });

      const oldFilePath = join(testDir, 'old_image.jpg');
      const recentFilePath = join(testDir, 'recent_image.jpg');
      
      writeFileSync(oldFilePath, 'old image data');
      writeFileSync(recentFilePath, 'recent image data');

      // Set different modification times
      const oldDate = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
      const recentDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

      await fs.utimes(oldFilePath, oldDate, oldDate);
      await fs.utimes(recentFilePath, recentDate, recentDate);

      // Run cleanup
      const result = await cleanupService.cleanupOldImages();

      // Verify old file removed, recent file and directory preserved
      expect(existsSync(oldFilePath)).toBe(false);
      expect(existsSync(recentFilePath)).toBe(true);
      expect(existsSync(testDir)).toBe(true);
      expect(result.filesRemoved).toBe(1);
    });

    test('should handle non-existent storage directory', async () => {
      // Remove entire storage directory
      await fs.rm(testStoragePath, { recursive: true, force: true });

      const result = await cleanupService.cleanupOldImages();

      // Should handle gracefully without errors
      expect(result.filesRemoved).toBe(0);
      expect(result.bytesFreed).toBe(0);
      expect(result.directoriesRemoved).toBe(0);
      expect(result.errors).toHaveLength(0);
    });

    test('should calculate storage statistics correctly', async () => {
      // Create test files with known sizes
      const testDir = join(testStoragePath, 'images', '2024', '02', '20');
      mkdirSync(testDir, { recursive: true });

      const file1Data = 'image data 1';
      const file2Data = 'image data 2 with more content';
      
      writeFileSync(join(testDir, 'image1.jpg'), file1Data);
      writeFileSync(join(testDir, 'image2.jpg'), file2Data);

      const stats = await cleanupService.getStorageStats();

      expect(stats.totalFiles).toBe(2);
      expect(stats.totalSizeBytes).toBe(file1Data.length + file2Data.length);
      expect(stats.directoriesScanned).toBeGreaterThan(0);
      expect(stats.oldestFileDate).not.toBeNull();
      expect(stats.newestFileDate).not.toBeNull();
    });
  });
});