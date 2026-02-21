import { promises as fs, existsSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { config } from '../config';
import { logger } from '../utils/logger';

export interface StorageStats {
  totalFiles: number;
  totalSizeBytes: number;
  oldestFileDate: Date | null;
  newestFileDate: Date | null;
  directoriesScanned: number;
}

export interface CleanupResult {
  filesRemoved: number;
  bytesFreed: number;
  directoriesRemoved: number;
  errors: string[];
}

export class ImageCleanupService {
  private readonly storagePath: string;
  private readonly retentionDays: number;

  constructor(storagePath?: string, retentionDays?: number) {
    this.storagePath = storagePath || config.storage.path;
    this.retentionDays = retentionDays || config.storage.retentionDays;
  }

  /**
   * Clean up images older than the retention period
   * Requirement 8.5: Remove images for posts older than 30 days
   */
  async cleanupOldImages(): Promise<CleanupResult> {
    const result: CleanupResult = {
      filesRemoved: 0,
      bytesFreed: 0,
      directoriesRemoved: 0,
      errors: []
    };

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - this.retentionDays);

    logger.info(`Starting image cleanup for files older than ${cutoffDate.toISOString()}`);

    try {
      const imagesPath = join(this.storagePath, 'images');
      
      if (!existsSync(imagesPath)) {
        logger.warn(`Images directory does not exist: ${imagesPath}`);
        return result;
      }

      await this.cleanupDirectory(imagesPath, cutoffDate, result);
      
      logger.info(`Cleanup completed: ${result.filesRemoved} files removed, ${result.bytesFreed} bytes freed, ${result.directoriesRemoved} directories removed`);
      
      if (result.errors.length > 0) {
        logger.warn(`Cleanup completed with ${result.errors.length} errors:`, result.errors);
      }

    } catch (error) {
      const errorMessage = `Failed to cleanup images: ${error instanceof Error ? error.message : String(error)}`;
      logger.error(errorMessage);
      result.errors.push(errorMessage);
    }

    return result;
  }

  /**
   * Get storage statistics for monitoring
   */
  async getStorageStats(): Promise<StorageStats> {
    const stats: StorageStats = {
      totalFiles: 0,
      totalSizeBytes: 0,
      oldestFileDate: null,
      newestFileDate: null,
      directoriesScanned: 0
    };

    try {
      const imagesPath = join(this.storagePath, 'images');
      
      if (!existsSync(imagesPath)) {
        logger.warn(`Images directory does not exist: ${imagesPath}`);
        return stats;
      }

      await this.scanDirectory(imagesPath, stats);
      
      logger.debug(`Storage stats: ${stats.totalFiles} files, ${stats.totalSizeBytes} bytes, ${stats.directoriesScanned} directories`);
      
    } catch (error) {
      logger.error(`Failed to get storage stats: ${error instanceof Error ? error.message : String(error)}`);
    }

    return stats;
  }

  /**
   * Check if storage space is running low and send alerts
   */
  async checkStorageAlerts(): Promise<void> {
    try {
      const stats = await this.getStorageStats();
      const sizeMB = stats.totalSizeBytes / (1024 * 1024);
      
      // Alert thresholds (configurable in future)
      const WARNING_SIZE_MB = 1000; // 1GB
      const CRITICAL_SIZE_MB = 5000; // 5GB
      const OLD_FILES_DAYS = this.retentionDays * 1.5; // 150% of retention period

      // Size-based alerts
      if (sizeMB > CRITICAL_SIZE_MB) {
        logger.error(`CRITICAL: Storage usage is ${sizeMB.toFixed(2)}MB (>${CRITICAL_SIZE_MB}MB threshold)`);
        // In production, this would trigger administrator notifications
      } else if (sizeMB > WARNING_SIZE_MB) {
        logger.warn(`WARNING: Storage usage is ${sizeMB.toFixed(2)}MB (>${WARNING_SIZE_MB}MB threshold)`);
      }

      // Age-based alerts
      if (stats.oldestFileDate) {
        const oldestAgeDays = (Date.now() - stats.oldestFileDate.getTime()) / (1000 * 60 * 60 * 24);
        if (oldestAgeDays > OLD_FILES_DAYS) {
          logger.warn(`WARNING: Oldest file is ${oldestAgeDays.toFixed(1)} days old (>${OLD_FILES_DAYS} days threshold)`);
        }
      }

      // File count alerts
      const MAX_FILES = 10000;
      if (stats.totalFiles > MAX_FILES) {
        logger.warn(`WARNING: ${stats.totalFiles} files in storage (>${MAX_FILES} files threshold)`);
      }

    } catch (error) {
      logger.error(`Failed to check storage alerts: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Recursively clean up a directory, removing old files and empty directories
   */
  private async cleanupDirectory(dirPath: string, cutoffDate: Date, result: CleanupResult): Promise<void> {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      let hasRemainingFiles = false;

      for (const entry of entries) {
        const fullPath = join(dirPath, entry.name);

        if (entry.isDirectory()) {
          await this.cleanupDirectory(fullPath, cutoffDate, result);
          
          // Check if directory is now empty
          try {
            const remainingEntries = await fs.readdir(fullPath);
            if (remainingEntries.length === 0) {
              await fs.rmdir(fullPath);
              result.directoriesRemoved++;
              logger.debug(`Removed empty directory: ${fullPath}`);
            } else {
              hasRemainingFiles = true;
            }
          } catch (error) {
            result.errors.push(`Failed to check/remove directory ${fullPath}: ${error instanceof Error ? error.message : String(error)}`);
            hasRemainingFiles = true;
          }
        } else if (entry.isFile()) {
          try {
            const stats = statSync(fullPath);
            
            if (stats.mtime < cutoffDate) {
              await fs.unlink(fullPath);
              result.filesRemoved++;
              result.bytesFreed += stats.size;
              logger.debug(`Removed old file: ${fullPath} (${stats.size} bytes)`);
            } else {
              hasRemainingFiles = true;
            }
          } catch (error) {
            result.errors.push(`Failed to process file ${fullPath}: ${error instanceof Error ? error.message : String(error)}`);
            hasRemainingFiles = true;
          }
        }
      }

    } catch (error) {
      result.errors.push(`Failed to read directory ${dirPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Recursively scan directory to collect statistics
   */
  private async scanDirectory(dirPath: string, stats: StorageStats): Promise<void> {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      stats.directoriesScanned++;

      for (const entry of entries) {
        const fullPath = join(dirPath, entry.name);

        if (entry.isDirectory()) {
          await this.scanDirectory(fullPath, stats);
        } else if (entry.isFile()) {
          try {
            const fileStats = statSync(fullPath);
            stats.totalFiles++;
            stats.totalSizeBytes += fileStats.size;

            // Track oldest and newest files
            if (!stats.oldestFileDate || fileStats.mtime < stats.oldestFileDate) {
              stats.oldestFileDate = fileStats.mtime;
            }
            if (!stats.newestFileDate || fileStats.mtime > stats.newestFileDate) {
              stats.newestFileDate = fileStats.mtime;
            }
          } catch (error) {
            logger.debug(`Failed to stat file ${fullPath}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
    } catch (error) {
      logger.debug(`Failed to scan directory ${dirPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

// Export singleton instance
export const imageCleanupService = new ImageCleanupService();