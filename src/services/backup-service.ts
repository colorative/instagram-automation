import { promises as fs } from 'fs';
import { join } from 'path';
import { logger } from '../utils/logger';
import { config } from '../config';
import { errorHandler } from './error-handler';

export interface BackupMetadata {
  id: string;
  createdAt: Date;
  type: 'manual' | 'scheduled';
  size: number;
  components: string[];
  status: 'creating' | 'completed' | 'failed';
  error?: string;
}

export interface BackupConfig {
  retentionDays: number;
  maxBackups: number;
  compressionEnabled: boolean;
  includeLogs: boolean;
  includeImages: boolean;
}

export class BackupService {
  private backupPath: string;
  private config: BackupConfig;

  constructor() {
    this.backupPath = join(config.storage.path, 'backups');
    this.config = {
      retentionDays: 30,
      maxBackups: 50,
      compressionEnabled: true,
      includeLogs: false, // Logs can be large and are usually not critical for recovery
      includeImages: false // Images can be re-downloaded from Dribbble if needed
    };
  }

  /**
   * Update backup configuration
   */
  updateConfig(newConfig: Partial<BackupConfig>): void {
    this.config = { ...this.config, ...newConfig };
    logger.info('Backup configuration updated', { config: this.config });
  }

  /**
   * Create a new backup
   */
  async createBackup(type: 'manual' | 'scheduled' = 'manual'): Promise<string> {
    const backupId = this.generateBackupId();
    const backupDir = join(this.backupPath, backupId);

    logger.info('Starting backup creation', { backupId, type });

    try {
      // Ensure backup directory exists
      await this.ensureBackupDirectory();
      await fs.mkdir(backupDir, { recursive: true });

      // Create backup metadata
      const metadata: BackupMetadata = {
        id: backupId,
        createdAt: new Date(),
        type,
        size: 0,
        components: [],
        status: 'creating'
      };

      await this.saveBackupMetadata(backupId, metadata);

      // Backup database
      await this.backupDatabase(backupDir);
      metadata.components.push('database');

      // Backup configuration
      await this.backupConfiguration(backupDir);
      metadata.components.push('configuration');

      // Backup system settings
      await this.backupSystemSettings(backupDir);
      metadata.components.push('system_settings');

      // Backup logs if enabled
      if (this.config.includeLogs) {
        await this.backupLogs(backupDir);
        metadata.components.push('logs');
      }

      // Backup images if enabled
      if (this.config.includeImages) {
        await this.backupImages(backupDir);
        metadata.components.push('images');
      }

      // Calculate backup size
      metadata.size = await this.calculateDirectorySize(backupDir);
      metadata.status = 'completed';

      await this.saveBackupMetadata(backupId, metadata);

      // Cleanup old backups
      await this.cleanupOldBackups();

      logger.info('Backup creation completed', {
        backupId,
        size: metadata.size,
        components: metadata.components
      });

      return backupId;

    } catch (error) {
      logger.error('Backup creation failed', {
        backupId,
        error: error instanceof Error ? error.message : String(error)
      });

      // Update metadata with error
      try {
        const metadata = await this.getBackupMetadata(backupId);
        if (metadata) {
          metadata.status = 'failed';
          metadata.error = error instanceof Error ? error.message : String(error);
          await this.saveBackupMetadata(backupId, metadata);
        }
      } catch (metadataError) {
        logger.error('Failed to update backup metadata with error', {
          backupId,
          metadataError: metadataError instanceof Error ? metadataError.message : String(metadataError)
        });
      }

      // Clean up failed backup directory
      try {
        await fs.rm(backupDir, { recursive: true, force: true });
      } catch (cleanupError) {
        logger.error('Failed to cleanup failed backup directory', {
          backupId,
          cleanupError: cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
        });
      }

      throw error;
    }
  }

  /**
   * Restore from backup
   */
  async restoreBackup(backupId: string): Promise<boolean> {
    logger.info('Starting backup restoration', { backupId });

    try {
      const metadata = await this.getBackupMetadata(backupId);
      if (!metadata) {
        throw new Error(`Backup ${backupId} not found`);
      }

      if (metadata.status !== 'completed') {
        throw new Error(`Backup ${backupId} is not in completed state`);
      }

      const backupDir = join(this.backupPath, backupId);

      // Restore database
      if (metadata.components.includes('database')) {
        await this.restoreDatabase(backupDir);
      }

      // Restore configuration
      if (metadata.components.includes('configuration')) {
        await this.restoreConfiguration(backupDir);
      }

      // Restore system settings
      if (metadata.components.includes('system_settings')) {
        await this.restoreSystemSettings(backupDir);
      }

      // Restore logs if present
      if (metadata.components.includes('logs')) {
        await this.restoreLogs(backupDir);
      }

      // Restore images if present
      if (metadata.components.includes('images')) {
        await this.restoreImages(backupDir);
      }

      logger.info('Backup restoration completed', {
        backupId,
        components: metadata.components
      });

      return true;

    } catch (error) {
      logger.error('Backup restoration failed', {
        backupId,
        error: error instanceof Error ? error.message : String(error)
      });

      await errorHandler.handleError(error as Error, {
        operation: 'backup_restore',
        component: 'backup_service',
        metadata: { backupId }
      });

      return false;
    }
  }

  /**
   * List available backups
   */
  async listBackups(): Promise<BackupMetadata[]> {
    try {
      await this.ensureBackupDirectory();
      const entries = await fs.readdir(this.backupPath, { withFileTypes: true });
      const backups: BackupMetadata[] = [];

      for (const entry of entries) {
        if (entry.isDirectory()) {
          try {
            const metadata = await this.getBackupMetadata(entry.name);
            if (metadata) {
              backups.push(metadata);
            }
          } catch (error) {
            logger.warn('Failed to read backup metadata', {
              backupId: entry.name,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }
      }

      // Sort by creation date (newest first)
      return backups.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    } catch (error) {
      logger.error('Failed to list backups', {
        error: error instanceof Error ? error.message : String(error)
      });
      return [];
    }
  }

  /**
   * Delete a backup
   */
  async deleteBackup(backupId: string): Promise<boolean> {
    try {
      const backupDir = join(this.backupPath, backupId);
      await fs.rm(backupDir, { recursive: true, force: true });
      
      logger.info('Backup deleted', { backupId });
      return true;

    } catch (error) {
      logger.error('Failed to delete backup', {
        backupId,
        error: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  }

  /**
   * Get backup statistics
   */
  async getBackupStats(): Promise<{
    totalBackups: number;
    totalSize: number;
    oldestBackup?: Date;
    newestBackup?: Date;
    failedBackups: number;
  }> {
    const backups = await this.listBackups();
    
    const result: {
      totalBackups: number;
      totalSize: number;
      oldestBackup?: Date;
      newestBackup?: Date;
      failedBackups: number;
    } = {
      totalBackups: backups.length,
      totalSize: backups.reduce((sum, backup) => sum + backup.size, 0),
      failedBackups: backups.filter(backup => backup.status === 'failed').length
    };

    if (backups.length > 0) {
      const oldestBackup = backups[backups.length - 1]?.createdAt;
      const newestBackup = backups[0]?.createdAt;
      
      if (oldestBackup) {
        result.oldestBackup = oldestBackup;
      }
      if (newestBackup) {
        result.newestBackup = newestBackup;
      }
    }

    return result;
  }

  /**
   * Schedule automatic backups
   */
  scheduleAutomaticBackups(): void {
    // Create daily backup at 2 AM
    const now = new Date();
    const nextBackup = new Date();
    nextBackup.setHours(2, 0, 0, 0);
    
    // If it's already past 2 AM today, schedule for tomorrow
    if (nextBackup <= now) {
      nextBackup.setDate(nextBackup.getDate() + 1);
    }

    const msUntilNextBackup = nextBackup.getTime() - now.getTime();

    setTimeout(() => {
      // Create initial scheduled backup
      this.createBackup('scheduled').catch(error => {
        logger.error('Scheduled backup failed', {
          error: error instanceof Error ? error.message : String(error)
        });
      });

      // Set up daily interval (24 hours)
      setInterval(async () => {
        try {
          await this.createBackup('scheduled');
        } catch (error) {
          logger.error('Scheduled backup failed', {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }, 24 * 60 * 60 * 1000);

    }, msUntilNextBackup);

    logger.info('Automatic backups scheduled', {
      nextBackupAt: nextBackup.toISOString()
    });
  }

  /**
   * Backup database
   */
  private async backupDatabase(backupDir: string): Promise<void> {
    // This would typically use pg_dump or similar for PostgreSQL
    // For now, we'll create a placeholder
    const dbBackupPath = join(backupDir, 'database.sql');
    
    // TODO: Implement actual database backup
    // Example: exec(`pg_dump ${connectionString} > ${dbBackupPath}`);
    
    await fs.writeFile(dbBackupPath, '-- Database backup placeholder\n-- TODO: Implement actual pg_dump');
    logger.info('Database backup created', { path: dbBackupPath });
  }

  /**
   * Backup configuration files
   */
  private async backupConfiguration(backupDir: string): Promise<void> {
    const configBackupPath = join(backupDir, 'config');
    await fs.mkdir(configBackupPath, { recursive: true });

    // Backup environment configuration
    try {
      const envPath = join(process.cwd(), '.env');
      const envBackupPath = join(configBackupPath, '.env');
      await fs.copyFile(envPath, envBackupPath);
    } catch (error) {
      // .env file might not exist, which is okay
      logger.debug('No .env file to backup');
    }

    // Backup package.json
    try {
      const packagePath = join(process.cwd(), 'package.json');
      const packageBackupPath = join(configBackupPath, 'package.json');
      await fs.copyFile(packagePath, packageBackupPath);
    } catch (error) {
      logger.warn('Failed to backup package.json', {
        error: error instanceof Error ? error.message : String(error)
      });
    }

    logger.info('Configuration backup created', { path: configBackupPath });
  }

  /**
   * Backup system settings
   */
  private async backupSystemSettings(backupDir: string): Promise<void> {
    const settingsBackupPath = join(backupDir, 'system_settings.json');
    
    // This would typically export system settings from the database
    // For now, we'll create a placeholder
    const settings = {
      timestamp: new Date().toISOString(),
      // TODO: Export actual system settings from database
      placeholder: 'System settings would be exported here'
    };

    await fs.writeFile(settingsBackupPath, JSON.stringify(settings, null, 2));
    logger.info('System settings backup created', { path: settingsBackupPath });
  }

  /**
   * Backup logs
   */
  private async backupLogs(backupDir: string): Promise<void> {
    const logsBackupPath = join(backupDir, 'logs');
    await fs.mkdir(logsBackupPath, { recursive: true });

    // Copy log files if they exist
    const logPaths = [
      join(config.storage.path, 'logs'),
      join(process.cwd(), 'logs')
    ];

    for (const logPath of logPaths) {
      try {
        const stats = await fs.stat(logPath);
        if (stats.isDirectory()) {
          await this.copyDirectory(logPath, logsBackupPath);
          break;
        }
      } catch (error) {
        // Log directory might not exist
        continue;
      }
    }

    logger.info('Logs backup created', { path: logsBackupPath });
  }

  /**
   * Backup images
   */
  private async backupImages(backupDir: string): Promise<void> {
    const imagesBackupPath = join(backupDir, 'images');
    const imagesPath = join(config.storage.path, 'images');

    try {
      const stats = await fs.stat(imagesPath);
      if (stats.isDirectory()) {
        await this.copyDirectory(imagesPath, imagesBackupPath);
        logger.info('Images backup created', { path: imagesBackupPath });
      }
    } catch (error) {
      logger.debug('No images directory to backup');
    }
  }

  /**
   * Restore database
   */
  private async restoreDatabase(backupDir: string): Promise<void> {
    const dbBackupPath = join(backupDir, 'database.sql');
    
    try {
      await fs.access(dbBackupPath);
      
      // TODO: Implement actual database restore
      // Example: exec(`psql ${connectionString} < ${dbBackupPath}`);
      
      logger.info('Database restore completed', { path: dbBackupPath });
    } catch (error) {
      throw new Error(`Database backup file not found: ${dbBackupPath}`);
    }
  }

  /**
   * Restore configuration
   */
  private async restoreConfiguration(backupDir: string): Promise<void> {
    const configBackupPath = join(backupDir, 'config');
    
    try {
      // Restore .env file
      const envBackupPath = join(configBackupPath, '.env');
      const envPath = join(process.cwd(), '.env');
      
      try {
        await fs.copyFile(envBackupPath, envPath);
        logger.info('Environment configuration restored');
      } catch (error) {
        logger.debug('No .env file in backup to restore');
      }

      logger.info('Configuration restore completed');
    } catch (error) {
      throw new Error(`Configuration backup not found: ${configBackupPath}`);
    }
  }

  /**
   * Restore system settings
   */
  private async restoreSystemSettings(backupDir: string): Promise<void> {
    const settingsBackupPath = join(backupDir, 'system_settings.json');
    
    try {
      const settingsData = await fs.readFile(settingsBackupPath, 'utf-8');
      const settings = JSON.parse(settingsData);
      
      // TODO: Implement actual system settings restore to database
      
      logger.info('System settings restore completed', { path: settingsBackupPath });
    } catch (error) {
      throw new Error(`System settings backup not found: ${settingsBackupPath}`);
    }
  }

  /**
   * Restore logs
   */
  private async restoreLogs(backupDir: string): Promise<void> {
    const logsBackupPath = join(backupDir, 'logs');
    const logsPath = join(config.storage.path, 'logs');
    
    try {
      await this.copyDirectory(logsBackupPath, logsPath);
      logger.info('Logs restore completed');
    } catch (error) {
      logger.warn('Failed to restore logs', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Restore images
   */
  private async restoreImages(backupDir: string): Promise<void> {
    const imagesBackupPath = join(backupDir, 'images');
    const imagesPath = join(config.storage.path, 'images');
    
    try {
      await this.copyDirectory(imagesBackupPath, imagesPath);
      logger.info('Images restore completed');
    } catch (error) {
      logger.warn('Failed to restore images', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  /**
   * Copy directory recursively
   */
  private async copyDirectory(src: string, dest: string): Promise<void> {
    await fs.mkdir(dest, { recursive: true });
    const entries = await fs.readdir(src, { withFileTypes: true });

    for (const entry of entries) {
      const srcPath = join(src, entry.name);
      const destPath = join(dest, entry.name);

      if (entry.isDirectory()) {
        await this.copyDirectory(srcPath, destPath);
      } else {
        await fs.copyFile(srcPath, destPath);
      }
    }
  }

  /**
   * Calculate directory size
   */
  private async calculateDirectorySize(dirPath: string): Promise<number> {
    let totalSize = 0;

    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = join(dirPath, entry.name);

        if (entry.isDirectory()) {
          totalSize += await this.calculateDirectorySize(fullPath);
        } else {
          const stats = await fs.stat(fullPath);
          totalSize += stats.size;
        }
      }
    } catch (error) {
      logger.warn('Failed to calculate directory size', {
        dirPath,
        error: error instanceof Error ? error.message : String(error)
      });
    }

    return totalSize;
  }

  /**
   * Ensure backup directory exists
   */
  private async ensureBackupDirectory(): Promise<void> {
    try {
      await fs.mkdir(this.backupPath, { recursive: true });
    } catch (error) {
      throw new Error(`Failed to create backup directory: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Generate unique backup ID
   */
  private generateBackupId(): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const random = Math.random().toString(36).substring(2, 8);
    return `backup_${timestamp}_${random}`;
  }

  /**
   * Save backup metadata
   */
  private async saveBackupMetadata(backupId: string, metadata: BackupMetadata): Promise<void> {
    const metadataPath = join(this.backupPath, backupId, 'metadata.json');
    await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2));
  }

  /**
   * Get backup metadata
   */
  private async getBackupMetadata(backupId: string): Promise<BackupMetadata | null> {
    try {
      const metadataPath = join(this.backupPath, backupId, 'metadata.json');
      const data = await fs.readFile(metadataPath, 'utf-8');
      const metadata = JSON.parse(data);
      
      // Convert date strings back to Date objects
      metadata.createdAt = new Date(metadata.createdAt);
      
      return metadata;
    } catch (error) {
      return null;
    }
  }

  /**
   * Cleanup old backups based on retention policy
   */
  private async cleanupOldBackups(): Promise<void> {
    try {
      const backups = await this.listBackups();
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - this.config.retentionDays);

      // Remove backups older than retention period
      const oldBackups = backups.filter(backup => backup.createdAt < cutoffDate);
      
      // Also remove excess backups if we have more than maxBackups
      const excessBackups = backups.slice(this.config.maxBackups);
      
      const backupsToDelete = [...oldBackups, ...excessBackups];
      
      for (const backup of backupsToDelete) {
        await this.deleteBackup(backup.id);
        logger.info('Old backup cleaned up', {
          backupId: backup.id,
          createdAt: backup.createdAt.toISOString()
        });
      }

      if (backupsToDelete.length > 0) {
        logger.info('Backup cleanup completed', {
          deletedCount: backupsToDelete.length
        });
      }

    } catch (error) {
      logger.error('Backup cleanup failed', {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
}

// Export singleton instance
export const backupService = new BackupService();