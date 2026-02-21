import { readFileSync } from 'fs';
import { join } from 'path';
import { connectDatabase } from './connection';
import { logger } from '../utils/logger';

interface Migration {
  id: string;
  filename: string;
  sql: string;
}

async function createMigrationsTable(): Promise<void> {
  const db = await connectDatabase();
  
  await db.query(`
    CREATE TABLE IF NOT EXISTS migrations (
      id VARCHAR(255) PRIMARY KEY,
      filename VARCHAR(255) NOT NULL,
      executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `);
}

async function getExecutedMigrations(): Promise<Set<string>> {
  const db = await connectDatabase();
  const result = await db.query('SELECT id FROM migrations ORDER BY executed_at');
  return new Set(result.rows.map(row => row.id));
}

async function executeMigration(migration: Migration): Promise<void> {
  const db = await connectDatabase();
  const client = await db.connect();
  
  try {
    await client.query('BEGIN');
    
    // Execute the migration SQL
    await client.query(migration.sql);
    
    // Record the migration as executed
    await client.query(
      'INSERT INTO migrations (id, filename) VALUES ($1, $2)',
      [migration.id, migration.filename]
    );
    
    await client.query('COMMIT');
    logger.info(`Migration ${migration.id} executed successfully`);
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error(`Migration ${migration.id} failed:`, error);
    throw error;
  } finally {
    client.release();
  }
}

function loadMigrations(): Migration[] {
  const migrationsDir = join(__dirname, 'migrations');
  const migrations: Migration[] = [];
  
  try {
    // For now, we'll manually list the migration files
    // In a production system, you'd scan the directory
    const migrationFiles = ['001_initial_schema.sql'];
    
    for (const filename of migrationFiles) {
      const filePath = join(migrationsDir, filename);
      const sql = readFileSync(filePath, 'utf-8');
      const id = filename.replace('.sql', '');
      
      migrations.push({ id, filename, sql });
    }
    
    return migrations.sort((a, b) => a.id.localeCompare(b.id));
  } catch (error) {
    logger.error('Failed to load migrations:', error);
    throw error;
  }
}

export async function runMigrations(): Promise<void> {
  try {
    logger.info('Starting database migrations...');
    
    await createMigrationsTable();
    const executedMigrations = await getExecutedMigrations();
    const allMigrations = loadMigrations();
    
    const pendingMigrations = allMigrations.filter(
      migration => !executedMigrations.has(migration.id)
    );
    
    if (pendingMigrations.length === 0) {
      logger.info('No pending migrations');
      return;
    }
    
    logger.info(`Found ${pendingMigrations.length} pending migrations`);
    
    for (const migration of pendingMigrations) {
      await executeMigration(migration);
    }
    
    logger.info('All migrations completed successfully');
  } catch (error) {
    logger.error('Migration failed:', error);
    throw error;
  }
}

// Allow running migrations directly
if (require.main === module) {
  runMigrations()
    .then(() => {
      logger.info('Migrations completed');
      process.exit(0);
    })
    .catch((error) => {
      logger.error('Migration failed:', error);
      process.exit(1);
    });
}