import { promises as fs, existsSync } from 'fs';
import { join, dirname, extname } from 'path';
import { createHash, randomUUID } from 'crypto';
import { config } from '../config';
import { logger } from '../utils/logger';
import { AppError, ValidationError } from '../types';

export interface ImageProcessingResult {
  localPath: string;
  identifier: string;
  sizeBytes: number;
  format: string;
}

export interface ImageValidationResult {
  isValid: boolean;
  format?: string;
  sizeBytes?: number;
  error?: string;
}

export class ImageProcessingService {
  private readonly storagePath: string;
  private readonly maxFileSize: number;
  private readonly supportedFormats = ['.jpg', '.jpeg', '.png', '.webp'];

  constructor(storagePath?: string, maxFileSize?: number) {
    this.storagePath = storagePath || config.storage.path;
    this.maxFileSize = maxFileSize || config.storage.maxFileSize;
  }

  /**
   * Download high-resolution image from Dribbble URL
   * Requirement 8.1: Download high-resolution images from Dribbble URLs
   * Requirement 8.3: Retry up to 3 times before marking as failed
   */
  async downloadImage(imageUrl: string, maxRetries: number = 3): Promise<string> {
    if (!imageUrl || !this.isValidImageUrl(imageUrl)) {
      throw new ValidationError('Invalid image URL provided');
    }

    let lastError: Error | null = null;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        logger.debug(`Downloading image (attempt ${attempt}/${maxRetries}): ${imageUrl}`);
        
        const result = await this.performDownload(imageUrl);
        
        logger.info(`Successfully downloaded image: ${imageUrl} -> ${result.localPath}`);
        return result.localPath;
        
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        logger.warn(`Download attempt ${attempt} failed for ${imageUrl}: ${lastError.message}`);
        
        if (attempt < maxRetries) {
          // Exponential backoff: 1s, 2s, 4s
          const delay = Math.pow(2, attempt - 1) * 1000;
          await this.sleep(delay);
        }
      }
    }

    const errorMessage = `Failed to download image after ${maxRetries} attempts: ${lastError?.message}`;
    logger.error(errorMessage, { imageUrl, lastError: lastError?.message });
    throw new AppError(errorMessage, 'IMAGE_DOWNLOAD_FAILED', 502);
  }

  /**
   * Validate image format and integrity
   * Requirement 8.4: Validate file integrity and format compatibility
   */
  async validateImageFormat(filePath: string): Promise<boolean> {
    try {
      const validation = await this.performValidation(filePath);
      return validation.isValid;
    } catch (error) {
      logger.error(`Image validation failed for ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /**
   * Generate unique identifier for stored images
   * Requirement 8.2: Save with unique identifiers
   */
  generateUniqueIdentifier(): string {
    // Combine timestamp and UUID for uniqueness
    const timestamp = Date.now().toString(36);
    const uuid = randomUUID().replace(/-/g, '').substring(0, 8);
    return `${timestamp}_${uuid}`;
  }

  /**
   * Get structured storage path for image
   * Requirement 8.2: Structured directory format with unique identifiers
   */
  getStoragePath(identifier: string, extension: string): string {
    const now = new Date();
    const year = now.getFullYear().toString();
    const month = (now.getMonth() + 1).toString().padStart(2, '0');
    const day = now.getDate().toString().padStart(2, '0');
    
    const filename = `${identifier}${extension}`;
    return join(this.storagePath, 'images', year, month, day, filename);
  }

  /**
   * Get detailed validation information about an image file
   */
  async getImageValidation(filePath: string): Promise<ImageValidationResult> {
    return this.performValidation(filePath);
  }

  /**
   * Clean up a specific image file
   */
  async removeImage(filePath: string): Promise<void> {
    try {
      if (existsSync(filePath)) {
        await fs.unlink(filePath);
        logger.debug(`Removed image file: ${filePath}`);
      }
    } catch (error) {
      logger.error(`Failed to remove image ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
      throw new AppError(`Failed to remove image: ${error instanceof Error ? error.message : String(error)}`, 'IMAGE_REMOVAL_FAILED');
    }
  }

  /**
   * Perform the actual image download
   */
  private async performDownload(imageUrl: string): Promise<ImageProcessingResult> {
    // Extract file extension from URL
    const urlExtension = this.extractExtension(imageUrl);
    const extension = this.supportedFormats.includes(urlExtension) ? urlExtension : '.jpg';
    
    // Generate unique identifier and storage path
    const identifier = this.generateUniqueIdentifier();
    const localPath = this.getStoragePath(identifier, extension);
    
    // Ensure directory exists
    await this.ensureDirectoryExists(dirname(localPath));
    
    // Download the image
    const response = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'Instagram-Automation-System/1.0'
      }
    });

    if (!response.ok) {
      throw new AppError(`HTTP ${response.status}: ${response.statusText}`, 'HTTP_ERROR', response.status);
    }

    const contentLength = response.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > this.maxFileSize) {
      throw new ValidationError(`Image too large: ${contentLength} bytes (max: ${this.maxFileSize})`);
    }

    // Get image data
    const arrayBuffer = await response.arrayBuffer();
    const imageBuffer = Buffer.from(arrayBuffer);

    // Validate size
    if (imageBuffer.length > this.maxFileSize) {
      throw new ValidationError(`Image too large: ${imageBuffer.length} bytes (max: ${this.maxFileSize})`);
    }

    // Write to file
    await fs.writeFile(localPath, imageBuffer);

    // Validate the downloaded file
    const validation = await this.performValidation(localPath);
    if (!validation.isValid) {
      // Clean up invalid file
      await this.removeImage(localPath);
      throw new ValidationError(`Downloaded image failed validation: ${validation.error}`);
    }

    return {
      localPath,
      identifier,
      sizeBytes: imageBuffer.length,
      format: validation.format || extension.substring(1)
    };
  }

  /**
   * Perform image validation
   */
  private async performValidation(filePath: string): Promise<ImageValidationResult> {
    try {
      if (!existsSync(filePath)) {
        return {
          isValid: false,
          error: 'File does not exist'
        };
      }

      const stats = await fs.stat(filePath);
      
      // Check file size
      if (stats.size === 0) {
        return {
          isValid: false,
          error: 'File is empty'
        };
      }

      if (stats.size > this.maxFileSize) {
        return {
          isValid: false,
          error: `File too large: ${stats.size} bytes (max: ${this.maxFileSize})`
        };
      }

      // Check file extension
      const extension = extname(filePath).toLowerCase();
      if (!this.supportedFormats.includes(extension)) {
        return {
          isValid: false,
          error: `Unsupported format: ${extension}`
        };
      }

      // Basic file header validation
      const buffer = await fs.readFile(filePath);
      const isValidFormat = this.validateFileHeader(buffer, extension);
      
      if (!isValidFormat) {
        return {
          isValid: false,
          error: `Invalid file header for ${extension} format`
        };
      }

      return {
        isValid: true,
        format: extension.substring(1),
        sizeBytes: stats.size
      };

    } catch (error) {
      return {
        isValid: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * Validate file header matches expected format
   */
  private validateFileHeader(buffer: Buffer, extension: string): boolean {
    if (buffer.length < 4) return false;

    const header = buffer.subarray(0, 4);
    
    switch (extension) {
      case '.jpg':
      case '.jpeg':
        // JPEG files start with FF D8 FF
        return header[0] === 0xFF && header[1] === 0xD8 && header[2] === 0xFF;
      
      case '.png':
        // PNG files start with 89 50 4E 47
        return header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4E && header[3] === 0x47;
      
      case '.webp':
        // WebP files have 'RIFF' at start and 'WEBP' at offset 8
        if (buffer.length < 12) return false;
        const riff = buffer.subarray(0, 4).toString('ascii');
        const webp = buffer.subarray(8, 12).toString('ascii');
        return riff === 'RIFF' && webp === 'WEBP';
      
      default:
        return false;
    }
  }

  /**
   * Extract file extension from URL
   */
  private extractExtension(url: string): string {
    try {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const extension = extname(pathname).toLowerCase();
      return extension || '.jpg'; // Default to .jpg if no extension
    } catch {
      return '.jpg'; // Default fallback
    }
  }

  /**
   * Validate if URL is a valid image URL
   */
  private isValidImageUrl(url: string): boolean {
    try {
      const urlObj = new URL(url);
      return urlObj.protocol === 'https:' || urlObj.protocol === 'http:';
    } catch {
      return false;
    }
  }

  /**
   * Ensure directory exists, creating it if necessary
   */
  private async ensureDirectoryExists(dirPath: string): Promise<void> {
    try {
      await fs.mkdir(dirPath, { recursive: true });
    } catch (error) {
      throw new AppError(`Failed to create directory ${dirPath}: ${error instanceof Error ? error.message : String(error)}`, 'DIRECTORY_CREATION_FAILED');
    }
  }

  /**
   * Sleep for specified milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Export singleton instance
export const imageProcessingService = new ImageProcessingService();