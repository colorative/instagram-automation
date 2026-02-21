# Instagram Automation System

An automated content curation and publishing platform that discovers trending design shots from Dribbble, processes them with AI-powered captions, and publishes them to Instagram while maintaining proper attribution and ethical standards.

## Features

- **Automated Content Discovery**: Fetches trending design shots from Dribbble API
- **Intelligent Filtering**: Filters content by engagement, date, and Instagram-suitable aspect ratios
- **AI-Powered Captions**: Generates Instagram-optimized captions with proper designer attribution
- **Queue-Based Processing**: Reliable job processing with Redis and BullMQ
- **Flexible Automation**: Supports both automatic and review-based publishing modes
- **Admin Dashboard**: Web interface for monitoring and manual control
- **Ethical Content Handling**: Ensures proper designer attribution at all stages

## Technology Stack

- **Backend**: Node.js, TypeScript, Express.js
- **Database**: PostgreSQL with migrations
- **Queue System**: Redis with BullMQ
- **Testing**: Jest with fast-check for property-based testing
- **External APIs**: Dribbble API, Instagram Graph API, OpenAI API

## Getting Started

### Prerequisites

- Node.js 18+ 
- PostgreSQL 14+
- Redis 6+
- npm or yarn

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

3. Copy environment configuration:
   ```bash
   cp .env.example .env
   ```

4. Configure your environment variables in `.env`

5. Run database migrations:
   ```bash
   npm run db:migrate
   ```

6. Start the development server:
   ```bash
   npm run dev
   ```

### Testing

Run the test suite:
```bash
npm test
```

Run tests with coverage:
```bash
npm run test:coverage
```

### Building

Build for production:
```bash
npm run build
```

Start production server:
```bash
npm start
```

## Project Structure

```
src/
├── config/           # Configuration management
├── database/         # Database connection and migrations
├── queue/           # Redis and BullMQ setup
├── types/           # TypeScript type definitions
├── utils/           # Utility functions and logger
├── test/            # Test setup and helpers
└── __tests__/       # Test files
```

## Development

### Database Migrations

Create a new migration:
1. Add SQL file to `src/database/migrations/`
2. Update the migration loader in `src/database/migrate.ts`
3. Run migrations: `npm run db:migrate`

### Queue Jobs

The system uses three main job queues:
- **Ingestion**: Fetches content from Dribbble
- **Processing**: Downloads images and generates captions  
- **Publishing**: Publishes to Instagram

### Testing Strategy

The project uses a dual testing approach:
- **Unit Tests**: Specific examples and edge cases
- **Property-Based Tests**: Universal properties across all inputs

## Configuration

Key configuration options in `.env`:

- `AUTOMATION_MODE`: `automatic` or `review`
- `LIKES_THRESHOLD`: Minimum likes for content selection
- `MAX_SHOTS_PER_DAY`: Maximum shots to process daily
- `MIN_SPACING_HOURS`: Minimum time between posts

## License

MIT License - see LICENSE file for details.