#!/usr/bin/env tsx

import { Pool } from 'pg';
import { readFileSync } from 'fs';
import { join } from 'path';
import { config as dotenvConfig } from 'dotenv';

// Load environment variables
dotenvConfig();

async function runMigration() {
  console.log('🚀 Running database migration...\n');

  const connectionString = process.env.SUPABASE_DATABASE_URL!;

  // Create PostgreSQL connection
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false }
  });

  try {
    // Test connection
    console.log('🔍 Testing database connection...');
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();
    console.log('✅ Database connection successful!');

    // Read the migration SQL
    const migrationSQL = readFileSync(join(__dirname, '../supabase/migrations/001_initial_schema.sql'), 'utf8');
    
    console.log('📝 Executing migration SQL...');
    
    // Execute the migration
    const client2 = await pool.connect();
    await client2.query(migrationSQL);
    client2.release();

    console.log('✅ Migration completed successfully!');
    
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration().catch(console.error);