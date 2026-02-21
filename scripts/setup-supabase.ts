#!/usr/bin/env tsx

/**
 * Supabase Setup Script
 * This script helps set up the Instagram Automation System with Supabase
 */

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { join } from 'path';
import { config as dotenvConfig } from 'dotenv';

// Load environment variables
dotenvConfig();

async function setupSupabase() {
  console.log('🚀 Setting up Instagram Automation System with Supabase...\n');

  // Check if Supabase configuration is available
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const useSupabase = process.env.USE_SUPABASE === 'true';

  if (!supabaseUrl || !supabaseServiceKey || !useSupabase) {
    console.error('❌ Missing Supabase configuration!');
    console.log('Please set the following environment variables:');
    console.log('- SUPABASE_URL');
    console.log('- SUPABASE_SERVICE_ROLE_KEY');
    console.log('- USE_SUPABASE=true');
    console.log('\nCurrent values:');
    console.log(`- SUPABASE_URL: ${supabaseUrl || 'NOT SET'}`);
    console.log(`- SUPABASE_SERVICE_ROLE_KEY: ${supabaseServiceKey ? 'SET' : 'NOT SET'}`);
    console.log(`- USE_SUPABASE: ${process.env.USE_SUPABASE || 'NOT SET'}`);
    process.exit(1);
  }

  // Initialize Supabase client with service role key
  const supabase = createClient(
    supabaseUrl,
    supabaseServiceKey,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    }
  );

  try {
    // Test connection
    console.log('🔍 Testing Supabase connection...');
    const { data, error } = await supabase.from('design_shots').select('count').limit(1);
    
    if (error && error.code !== 'PGRST116') { // PGRST116 is "relation does not exist"
      console.error('❌ Failed to connect to Supabase:', error.message);
      process.exit(1);
    }

    console.log('✅ Supabase connection successful!');

    // Check if tables exist
    console.log('\n🔍 Checking database schema...');
    
    // Test each table individually
    const requiredTables = ['design_shots', 'post_items', 'system_settings'];
    const existingTables = [];
    
    for (const table of requiredTables) {
      try {
        const { error } = await supabase.from(table).select('*').limit(1);
        if (!error) {
          existingTables.push(table);
        }
      } catch (e) {
        // Table doesn't exist
      }
    }

    const missingTables = requiredTables.filter(table => !existingTables.includes(table));

    if (missingTables.length > 0) {
      console.log(`⚠️  Missing tables: ${missingTables.join(', ')}`);
      console.log('\n📝 To set up the database schema, run the migration:');
      console.log('1. Install Supabase CLI: npm install -g supabase');
      console.log('2. Login to Supabase: supabase login');
      console.log('3. Link your project: supabase link --project-ref YOUR_PROJECT_REF');
      console.log('4. Run migration: supabase db push');
      console.log('\nOr manually run the SQL from: supabase/migrations/001_initial_schema.sql');
    } else {
      console.log('✅ All required tables exist!');
      console.log(`Found tables: ${existingTables.join(', ')}`);
    }

    // Check system settings
    console.log('\n🔍 Checking system settings...');
    const { data: settings, error: settingsError } = await supabase
      .from('system_settings')
      .select('key, value');

    if (settingsError) {
      console.log('⚠️  System settings table not accessible, this is normal for a new setup');
    } else {
      console.log(`✅ Found ${settings?.length || 0} system settings`);
      if (settings && settings.length > 0) {
        console.log('Current settings:');
        settings.forEach(setting => {
          console.log(`  - ${setting.key}: ${JSON.stringify(setting.value)}`);
        });
      }
    }

    console.log('\n🎉 Supabase setup check complete!');
    console.log('\n📋 Next steps:');
    console.log('1. Configure your API keys in .env file:');
    console.log('   - DRIBBBLE_API_KEY');
    console.log('   - INSTAGRAM_ACCESS_TOKEN');
    console.log('   - INSTAGRAM_BUSINESS_ACCOUNT_ID');
    console.log('2. Set up Redis for job queuing');
    console.log('3. Run: npm run dev');

  } catch (error) {
    console.error('❌ Setup failed:', error);
    process.exit(1);
  }
}

// Run the setup
if (require.main === module) {
  setupSupabase().catch(console.error);
}

export { setupSupabase };