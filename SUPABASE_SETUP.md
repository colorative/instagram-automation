# Supabase Setup Guide

This guide will help you migrate the Instagram Automation System from PostgreSQL to Supabase.

## Prerequisites

1. A Supabase account (sign up at [supabase.com](https://supabase.com))
2. Node.js and npm installed
3. Supabase CLI (optional but recommended)

## Step 1: Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign in
2. Click "New Project"
3. Choose your organization
4. Enter project details:
   - Name: `instagram-automation`
   - Database Password: Choose a strong password
   - Region: Choose closest to your users
5. Click "Create new project"

## Step 2: Get Your Supabase Credentials

Once your project is created, go to Settings > API:

1. **Project URL**: `https://your-project-ref.supabase.co`
2. **Anon Key**: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` (public key)
3. **Service Role Key**: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` (secret key)

## Step 3: Update Environment Variables

Update your `.env` file with the Supabase credentials:

```env
# Enable Supabase
USE_SUPABASE=true

# Supabase Configuration
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-anon-key-here
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here

# Database URL (for direct PostgreSQL connections)
SUPABASE_DATABASE_URL=postgresql://postgres:[YOUR-PASSWORD]@db.your-project-ref.supabase.co:5432/postgres

# OpenAI API Key (add your key here)
OPENAI_API_KEY=your-openai-api-key-here
```

## Step 4: Set Up Database Schema

### Option A: Using Supabase CLI (Recommended)

1. Install Supabase CLI:
   ```bash
   npm install -g supabase
   ```

2. Login to Supabase:
   ```bash
   supabase login
   ```

3. Link your project:
   ```bash
   supabase link --project-ref your-project-ref
   ```

4. Push the migration:
   ```bash
   supabase db push
   ```

### Option B: Manual SQL Execution

1. Go to your Supabase project dashboard
2. Navigate to SQL Editor
3. Copy and paste the contents of `supabase/migrations/001_initial_schema.sql`
4. Click "Run" to execute the migration

## Step 5: Install Dependencies

```bash
npm install @supabase/supabase-js
```

## Step 6: Test the Setup

Run the setup verification script:

```bash
npm run setup:supabase
```

This will:
- Test the Supabase connection
- Verify database schema
- Check system settings
- Provide next steps

## Step 7: Start the Application

```bash
npm run dev
```

## Features with Supabase

### Real-time Updates
Supabase provides real-time subscriptions for database changes. The system can now:
- Show live updates in the dashboard
- Real-time post status changes
- Live system health monitoring

### Built-in Authentication
Supabase includes authentication out of the box:
- User management
- Row Level Security (RLS)
- JWT tokens

### API Auto-generation
Supabase automatically generates REST and GraphQL APIs for your tables.

## Database Access Patterns

The system supports both:

1. **Supabase Client**: For simple CRUD operations and real-time features
2. **Direct PostgreSQL**: For complex queries and transactions

```typescript
// Using Supabase client
import { getSupabaseClient } from './database/supabase';
const supabase = getSupabaseClient();
const { data, error } = await supabase.from('design_shots').select('*');

// Using direct PostgreSQL
import { getDatabase } from './database/connection';
const db = await getDatabase();
const result = await db.query('SELECT * FROM design_shots WHERE likes > $1', [100]);
```

## Migration from PostgreSQL

If you're migrating from an existing PostgreSQL database:

1. Export your existing data:
   ```bash
   pg_dump your_database > backup.sql
   ```

2. Import to Supabase:
   ```bash
   psql "postgresql://postgres:[PASSWORD]@db.your-project-ref.supabase.co:5432/postgres" < backup.sql
   ```

## Troubleshooting

### Connection Issues
- Verify your Supabase URL and keys
- Check if your IP is allowed (Supabase allows all IPs by default)
- Ensure `USE_SUPABASE=true` in your environment

### Schema Issues
- Run the migration script manually in SQL Editor
- Check Row Level Security policies
- Verify table permissions

### Performance
- Use connection pooling for high-traffic applications
- Consider using Supabase Edge Functions for complex operations
- Monitor query performance in the Supabase dashboard

## Security Considerations

1. **Row Level Security**: Enabled by default, policies are configured for service role access
2. **API Keys**: Keep service role key secret, only use anon key in client-side code
3. **Database Access**: Direct PostgreSQL access uses SSL in production
4. **Environment Variables**: Never commit API keys to version control

## Support

- [Supabase Documentation](https://supabase.com/docs)
- [Supabase Discord](https://discord.supabase.com)
- [GitHub Issues](https://github.com/supabase/supabase/issues)

## Cost Considerations

Supabase pricing:
- **Free Tier**: 500MB database, 2GB bandwidth, 50MB file storage
- **Pro Tier**: $25/month for production applications
- **Pay-as-you-go**: For high-traffic applications

Monitor usage in your Supabase dashboard to avoid unexpected charges.