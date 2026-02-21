# Design Document: Instagram Automation System

## Overview

The Instagram Automation System is a microservices-based platform that automatically curates design content from Dribbble and publishes it to Instagram with AI-enhanced captions. The system follows a queue-driven architecture with Redis-backed job processing, ensuring reliability and scalability while maintaining ethical content attribution standards.

### Key Design Principles

- **Reliability First**: All operations are idempotent with comprehensive retry mechanisms
- **Ethical Content Handling**: Designer attribution is preserved at every stage
- **Scalable Architecture**: Microservices design allows independent scaling of components
- **Fail-Safe Operations**: System degrades gracefully when external services are unavailable
- **Audit Trail**: Complete logging and status tracking for all operations

## Architecture

### System Architecture Diagram

```mermaid
graph TB
    subgraph "External APIs"
        DA[Dribbble API]
        IA[Instagram Graph API]
        AI[AI Caption Service]
    end
    
    subgraph "Core Services"
        IS[Ingestion Service]
        PS[Processing Service]
        PUB[Publishing Service]
        WEB[Web Dashboard]
    end
    
    subgraph "Data Layer"
        REDIS[(Redis Queue)]
        DB[(PostgreSQL)]
        FS[File Storage]
    end
    
    subgraph "Job Processing"
        CRON[Cron Scheduler]
        WORKER[Queue Workers]
    end
    
    CRON --> IS
    IS --> DA
    IS --> REDIS
    REDIS --> WORKER
    WORKER --> PS
    PS --> AI
    PS --> FS
    PS --> DB
    WORKER --> PUB
    PUB --> IA
    WEB --> DB
    WEB --> REDIS
```

### Service Responsibilities

**Ingestion Service**: Fetches and filters Dribbble content, applies ranking algorithm
**Processing Service**: Downloads images, generates captions, manages post lifecycle
**Publishing Service**: Handles Instagram API integration and scheduling
**Web Dashboard**: Provides admin interface for monitoring and manual control
**Queue Workers**: Process jobs asynchronously with retry logic and error handling

### Technology Stack

- **Backend**: Node.js with Express.js framework
- **Queue System**: BullMQ with Redis for job management and persistence
- **Database**: PostgreSQL for structured data, Redis for caching and sessions
- **File Storage**: Local filesystem with structured directory organization
- **Frontend**: Next.js with React, Tailwind CSS, and shadcn/ui components
- **External APIs**: Dribbble API v2, Instagram Graph API, OpenAI API for captions

## Components and Interfaces

### Core Data Models

```typescript
interface DesignShot {
  id: string;
  dribbbleId: number;
  title: string;
  description: string;
  imageUrl: string;
  authorName: string;
  authorUrl: string;
  likes: number;
  views: number;
  comments: number;
  createdAt: Date;
  aspectRatio: '1:1' | '4:5';
  tags: string[];
}

interface PostItem {
  id: string;
  designShotId: string;
  status: PostStatus;
  score: number;
  caption: string;
  hashtags: string[];
  localImagePath: string;
  scheduledAt?: Date;
  publishedAt?: Date;
  instagramPostId?: string;
  errorMessage?: string;
  retryCount: number;
  createdAt: Date;
  updatedAt: Date;
}

enum PostStatus {
  DRAFT = 'draft',
  PENDING_REVIEW = 'pending_review',
  SCHEDULED = 'scheduled',
  POSTED = 'posted',
  FAILED = 'failed',
  REJECTED = 'rejected'
}
```

### Service Interfaces

**Ingestion Service API**:
```typescript
interface IngestionService {
  fetchTrendingShots(): Promise<DesignShot[]>;
  filterByDate(shots: DesignShot[], hours: number): DesignShot[];
  filterByEngagement(shots: DesignShot[], threshold: number): DesignShot[];
  filterByAspectRatio(shots: DesignShot[]): DesignShot[];
  calculateScore(shot: DesignShot): number;
  selectTopShots(shots: DesignShot[], count: number): DesignShot[];
}
```

**Processing Service API**:
```typescript
interface ProcessingService {
  downloadImage(imageUrl: string): Promise<string>;
  generateCaption(shot: DesignShot): Promise<string>;
  createPostItem(shot: DesignShot, caption: string): Promise<PostItem>;
  validateImageFormat(filePath: string): Promise<boolean>;
}
```

**Publishing Service API**:
```typescript
interface PublishingService {
  schedulePost(postItem: PostItem): Promise<void>;
  publishToInstagram(postItem: PostItem): Promise<string>;
  validateScheduleTime(scheduledAt: Date): boolean;
  checkRateLimit(): Promise<boolean>;
}
```

### Queue Job Definitions

```typescript
interface IngestionJob {
  type: 'ingestion';
  data: {
    targetDate: string;
    maxShots: number;
  };
}

interface ProcessingJob {
  type: 'processing';
  data: {
    designShotId: string;
    automationMode: 'automatic' | 'review';
  };
}

interface PublishingJob {
  type: 'publishing';
  data: {
    postItemId: string;
    scheduledAt: Date;
  };
}
```

## Data Models

### Database Schema

**design_shots table**:
```sql
CREATE TABLE design_shots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dribbble_id INTEGER UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  image_url VARCHAR(500) NOT NULL,
  author_name VARCHAR(100) NOT NULL,
  author_url VARCHAR(500) NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  aspect_ratio VARCHAR(10) NOT NULL CHECK (aspect_ratio IN ('1:1', '4:5')),
  tags JSONB DEFAULT '[]',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  ingested_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

**post_items table**:
```sql
CREATE TABLE post_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  design_shot_id UUID NOT NULL REFERENCES design_shots(id),
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  score DECIMAL(10,2) NOT NULL,
  caption TEXT NOT NULL,
  hashtags JSONB DEFAULT '[]',
  local_image_path VARCHAR(500),
  scheduled_at TIMESTAMP WITH TIME ZONE,
  published_at TIMESTAMP WITH TIME ZONE,
  instagram_post_id VARCHAR(100),
  error_message TEXT,
  retry_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

**system_settings table**:
```sql
CREATE TABLE system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### File Storage Structure

```
/storage/
├── images/
│   ├── YYYY/
│   │   ├── MM/
│   │   │   ├── DD/
│   │   │   │   ├── {post_id}_original.jpg
│   │   │   │   └── {post_id}_processed.jpg
├── backups/
│   ├── daily/
│   └── weekly/
└── logs/
    ├── ingestion/
    ├── processing/
    └── publishing/
```

### Configuration Management

```typescript
interface SystemConfig {
  dribbble: {
    apiKey: string;
    rateLimit: number; // 60 requests per minute
    likesThreshold: number;
    maxShotsPerDay: number;
  };
  instagram: {
    accessToken: string;
    businessAccountId: string;
    rateLimit: number; // 200 requests per hour
    maxPostsPerDay: number; // 50 posts per 24 hours
  };
  ai: {
    apiKey: string;
    model: string;
    maxTokens: number;
    temperature: number;
  };
  automation: {
    mode: 'automatic' | 'review';
    postingWindows: TimeWindow[];
    minSpacingHours: number;
  };
  storage: {
    retentionDays: number;
    maxFileSize: number;
  };
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Content Filtering Consistency
*For any* collection of design shots from Dribbble, applying the filtering criteria (24-hour creation window, engagement threshold, Instagram-suitable aspect ratios) should result in a subset where every shot meets all three criteria simultaneously.
**Validates: Requirements 1.2, 1.3, 1.4**

### Property 2: Score Calculation Determinism
*For any* design shot with engagement metrics (likes, views, comments), the calculated score should always equal (likes * 0.6) + (views * 0.3) + (comments * 0.1), and identical inputs should produce identical scores.
**Validates: Requirements 2.1**

### Property 3: Selection and Ranking Consistency
*For any* collection of scored design shots, selecting the top N shots should return the N highest-scoring items, with ties broken by creation timestamp (newer first).
**Validates: Requirements 2.2, 2.3**

### Property 4: Designer Attribution Preservation
*For any* design shot processed through the system, the original designer's name and profile information must be preserved and prominently displayed in all generated content, captions, and UI displays, and the system must never claim ownership of the design work.
**Validates: Requirements 3.2, 10.1, 10.2, 10.3, 10.5**

### Property 5: Caption Generation Compliance
*For any* design shot, generated captions should be Instagram-optimized, contain relevant hashtags (maximum 30), include explicit designer credit, and never claim ownership of the design work.
**Validates: Requirements 3.1, 3.4, 3.5**

### Property 6: Post Status Lifecycle Integrity
*For any* post item, status transitions should follow the valid state machine: draft → (pending_review OR scheduled) → posted, with failed and rejected as terminal error states, and status changes should always include appropriate timestamps.
**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5**

### Property 7: Retry Logic Consistency
*For any* failed operation (API requests, image downloads, publishing), the system should implement exponential backoff retry logic with a maximum of 3 attempts before marking the operation as failed.
**Validates: Requirements 1.5, 5.4, 8.3, 9.3**

### Property 8: Scheduling Window Compliance
*For any* post scheduled for publication, the scheduled time should fall within the configured posting windows for that day, and multiple posts on the same day should be spaced at least 4 hours apart.
**Validates: Requirements 5.2, 11.2, 11.3**

### Property 9: Image Processing Integrity
*For any* design shot, downloaded images should be stored in the structured directory format with unique identifiers, validated for integrity and format compatibility, and cleaned up after 30 days.
**Validates: Requirements 8.1, 8.2, 8.4, 8.5**

### Property 10: Error Handling and Logging Completeness
*For any* system error or failure, detailed error information with timestamps should be logged, and critical failures should trigger administrator notifications while allowing the system to continue processing other content.
**Validates: Requirements 9.1, 9.2, 9.4**

### Property 11: Automation Mode Behavior Consistency
*For any* automation mode setting (automatic or review), the system should consistently apply the mode's behavior to all subsequent posts: automatic mode should process and schedule without intervention, while review mode should require human approval.
**Validates: Requirements 7.1, 7.2, 7.3**

### Property 12: Data Persistence and Recovery Reliability
*For any* system operation, all metadata (scores, timestamps, status history) should be persisted completely, configuration changes should maintain audit trails, and system restarts should restore queue state and continue processing from the last checkpoint.
**Validates: Requirements 12.1, 12.2, 12.3**

### Property 13: Ethical Content Rejection
*For any* design shot with missing or incomplete attribution data, the system should reject the content and exclude it from processing rather than publish without proper designer credit.
**Validates: Requirements 10.4**

### Property 14: Rate Limit Compliance
*For any* external API interaction (Dribbble, Instagram), the system should respect rate limits (60/minute for Dribbble, 200/hour for Instagram), queue requests when limits are reached, and retry with appropriate delays.
**Validates: Requirements 5.3**

### Property 15: Instagram Publishing Integration
*For any* successful post publication, the system should use official Instagram Graph API endpoints, store the returned Instagram post ID for reference, and update the post status to "posted" with timestamp.
**Validates: Requirements 5.1, 5.5**

## Error Handling

### Error Categories and Responses

**External API Failures**:
- Dribbble API unavailable: Log error, skip ingestion cycle, retry next scheduled run
- Instagram API unavailable: Queue posts for later retry, notify administrators if extended outage
- AI Service unavailable: Use fallback caption templates with designer attribution

**Data Integrity Issues**:
- Corrupted image files: Skip affected post, log error, continue with remaining posts
- Missing designer attribution: Reject post immediately, log ethical violation attempt
- Invalid configuration: Use safe defaults, notify administrators, log configuration errors

**Resource Constraints**:
- Storage space low: Clean up old files, compress images, notify administrators
- Memory pressure: Reduce concurrent processing, implement graceful degradation
- Network connectivity issues: Implement exponential backoff, queue operations for retry

### Retry Strategies

**Exponential Backoff Formula**: `delay = base_delay * (2 ^ attempt_number)` with jitter
**Maximum Retry Attempts**: 3 for all operations
**Base Delays**: 1 second for API calls, 5 seconds for file operations, 30 seconds for publishing

### Monitoring and Alerting

**Critical Alerts** (immediate notification):
- System unable to publish for 24+ hours
- Data corruption detected
- Authentication failures with external APIs
- Storage space below 10%

**Warning Alerts** (daily digest):
- High retry rates (>20% of operations)
- Posts pending review for 48+ hours
- Unusual engagement score patterns
- Configuration changes

## Testing Strategy

### Dual Testing Approach

The system requires both unit testing and property-based testing for comprehensive coverage:

**Unit Tests** focus on:
- Specific examples and edge cases (empty responses, malformed data)
- Integration points between services
- Error conditions and boundary values
- UI component behavior and user interactions

**Property-Based Tests** focus on:
- Universal properties that hold across all inputs
- Comprehensive input coverage through randomization
- Correctness properties defined in this design document
- System behavior under various data conditions

### Property-Based Testing Configuration

**Testing Framework**: fast-check for Node.js/TypeScript
**Test Configuration**: Minimum 100 iterations per property test
**Test Tagging**: Each property test must reference its design document property using the format:
`// Feature: instagram-automation, Property {number}: {property_text}`

**Example Property Test Structure**:
```typescript
// Feature: instagram-automation, Property 2: Score Calculation Determinism
test('score calculation is deterministic', () => {
  fc.assert(fc.property(
    fc.record({
      likes: fc.nat(10000),
      views: fc.nat(100000),
      comments: fc.nat(1000)
    }),
    (metrics) => {
      const score1 = calculateScore(metrics);
      const score2 = calculateScore(metrics);
      const expectedScore = (metrics.likes * 0.6) + (metrics.views * 0.3) + (metrics.comments * 0.1);
      
      expect(score1).toBe(score2); // Deterministic
      expect(score1).toBe(expectedScore); // Correct formula
    }
  ));
});
```

### Testing Coverage Requirements

**Each correctness property must be implemented by exactly one property-based test**
**Unit tests complement property tests by covering**:
- Specific error scenarios (network timeouts, malformed responses)
- UI interaction flows (button clicks, form submissions)
- Integration testing between services
- Performance and resource usage validation

**Test Environment Setup**:
- Mock external APIs (Dribbble, Instagram, AI services)
- Use test database with sample data
- Implement file system mocking for image operations
- Configure test Redis instance for queue operations