# Instagram Automation System - Complete Setup Guide

This guide covers the complete setup process including Supabase migration and API key configuration.

## 🚀 Quick Start

1. **Clone and Install**
   ```bash
   git clone <repository-url>
   cd instagram-automation-system
   npm install
   ```

2. **Configure Environment**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Set up Database (Supabase)**
   ```bash
   npm run setup:supabase
   ```

4. **Start Development**
   ```bash
   npm run dev
   ```

## 📋 Prerequisites

- Node.js 18+ and npm
- Supabase account
- Redis instance (local or cloud)
- API keys for external services

## 🔧 Configuration

### 1. Supabase Database Setup

**Create Supabase Project:**
1. Go to [supabase.com](https://supabase.com)
2. Create new project: `instagram-automation`
3. Note your project credentials

**Update .env file:**
```env
USE_SUPABASE=true
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

**Run Database Migration:**
```bash
# Option 1: Using Supabase CLI (recommended)
npm install -g supabase
supabase login
supabase link --project-ref your-project-ref
supabase db push

# Option 2: Manual SQL execution
# Copy contents of supabase/migrations/001_initial_schema.sql
# Paste in Supabase SQL Editor and run
```

### 2. API Keys Configuration

**OpenAI API (for caption generation):**
```env
OPENAI_API_KEY=sk-proj-your-openai-key-here
OPENAI_MODEL=gpt-3.5-turbo
```

> **Note:** The provided API key has exceeded quota. You'll need to:
> - Add billing to your OpenAI account, or
> - Use a different API key with available credits

**Dribbble API (for content ingestion):**
```env
DRIBBBLE_API_KEY=your-dribbble-api-key
```

Get your key from: [Dribbble Developer Portal](https://dribbble.com/account/applications)

**Instagram API (for publishing):**
```env
INSTAGRAM_ACCESS_TOKEN=your-instagram-access-token
INSTAGRAM_BUSINESS_ACCOUNT_ID=your-business-account-id
```

Set up Instagram Business API:
1. Create Facebook App
2. Add Instagram Basic Display product
3. Get long-lived access token
4. Convert personal account to business account

### 3. Redis Configuration

**Local Redis:**
```env
REDIS_URL=redis://localhost:6379
REDIS_HOST=localhost
REDIS_PORT=6379
```

**Cloud Redis (recommended for production):**
```env
REDIS_URL=redis://username:password@host:port
```

Popular Redis providers:
- [Redis Cloud](https://redis.com/redis-enterprise-cloud/)
- [Upstash](https://upstash.com/)
- [AWS ElastiCache](https://aws.amazon.com/elasticache/)

## 🗂️ Project Structure

```
instagram-automation-system/
├── src/
│   ├── config/           # Configuration management
│   ├── database/         # Database connections & migrations
│   ├── services/         # Business logic services
│   ├── queue/           # Job queue management
│   ├── types/           # TypeScript type definitions
│   └── utils/           # Utility functions
├── dashboard/           # Next.js admin dashboard
├── supabase/           # Supabase migrations & config
├── scripts/            # Setup and utility scripts
└── storage/            # File storage directory
```

## 🧪 Testing

**Run all tests:**
```bash
npm test
```

**Run specific test suites:**
```bash
# Unit tests
npm test -- --testPathPattern="unit"

# Integration tests
npm test -- --testPathPattern="integration"

# Property-based tests
npm test -- --testPathPattern="property"

# Performance tests
npm test -- --testPathPattern="performance"

# Security tests
npm test -- --testPathPattern="security"
```

**Test with coverage:**
```bash
npm run test:coverage
```

## 🚀 Deployment

### Environment Setup

**Production Environment Variables:**
```env
NODE_ENV=production
USE_SUPABASE=true

# Supabase Production
SUPABASE_URL=https://your-prod-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-prod-service-key

# Security
JWT_SECRET=your-very-long-random-jwt-secret
SESSION_SECRET=your-very-long-random-session-secret

# External APIs
OPENAI_API_KEY=your-production-openai-key
DRIBBBLE_API_KEY=your-dribbble-api-key
INSTAGRAM_ACCESS_TOKEN=your-instagram-token
INSTAGRAM_BUSINESS_ACCOUNT_ID=your-business-id

# Redis (production)
REDIS_URL=your-production-redis-url
```

### Deployment Options

**1. Vercel (Recommended for Next.js dashboard)**
```bash
npm install -g vercel
vercel --prod
```

**2. Railway**
```bash
npm install -g @railway/cli
railway login
railway deploy
```

**3. Docker**
```bash
docker build -t instagram-automation .
docker run -p 3000:3000 --env-file .env instagram-automation
```

## 📊 Monitoring & Maintenance

### Health Checks

The system includes built-in health monitoring:
- Database connectivity
- Redis queue status
- External API rate limits
- Storage space usage

Access health dashboard at: `http://localhost:3000/health`

### Logs

Logs are structured and include:
- Timestamp
- Log level (error, warn, info, debug)
- Service context
- Request/operation details

Configure log level:
```env
LOG_LEVEL=info  # error, warn, info, debug
```

### Backup & Recovery

**Database Backup (Supabase):**
- Automatic daily backups included in Supabase Pro plan
- Manual backup: Use Supabase dashboard or CLI

**File Storage Backup:**
```bash
# Backup storage directory
tar -czf storage-backup-$(date +%Y%m%d).tar.gz storage/
```

## 🔒 Security Considerations

1. **API Keys**: Never commit API keys to version control
2. **Environment Variables**: Use secure environment variable management
3. **Database**: Row Level Security (RLS) enabled in Supabase
4. **Rate Limiting**: Built-in rate limiting for all external APIs
5. **Input Validation**: All user inputs are validated and sanitized
6. **HTTPS**: Always use HTTPS in production

## 🐛 Troubleshooting

### Common Issues

**Database Connection Failed:**
- Check Supabase URL and service key
- Verify project is not paused
- Check IP allowlist (Supabase allows all by default)

**OpenAI API Quota Exceeded:**
- Add billing to OpenAI account
- Check usage in OpenAI dashboard
- Consider using fallback caption generation

**Redis Connection Failed:**
- Verify Redis is running locally
- Check Redis URL format
- Test connection with Redis CLI

**Instagram API Errors:**
- Verify access token is valid and not expired
- Check business account setup
- Review Instagram API rate limits

### Debug Mode

Enable debug logging:
```env
LOG_LEVEL=debug
NODE_ENV=development
```

### Support

- Check existing GitHub issues
- Review API documentation for external services
- Monitor system health dashboard
- Check application logs

## 📈 Performance Optimization

### Database
- Use connection pooling (enabled by default)
- Monitor query performance in Supabase dashboard
- Consider read replicas for high-traffic scenarios

### Caching
- Redis caching for frequently accessed data
- Image caching with CDN
- API response caching

### Scaling
- Horizontal scaling with multiple instances
- Queue-based processing for background jobs
- CDN for static assets

## 🔄 Updates & Maintenance

### Regular Maintenance
- Monitor API rate limits and usage
- Clean up old files (automated)
- Review and rotate API keys
- Update dependencies regularly

### Version Updates
```bash
# Check for updates
npm outdated

# Update dependencies
npm update

# Update major versions carefully
npm install package@latest
```

This completes the setup guide for the Instagram Automation System with Supabase integration!