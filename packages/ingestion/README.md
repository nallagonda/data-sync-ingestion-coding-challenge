# DataSync Ingestion Solution

A production-ready, high-throughput data ingestion system that extracts 3,000,000+ events from the DataSync Analytics API and stores them in PostgreSQL.

## 🚀 Quick Start

1. **Set your API key** in `.env`:
```bash
TARGET_API_KEY=your_actual_api_key_here
```

2. **Run the ingestion**:
```bash
sh run-ingestion.sh
```

That's it! The script will automatically:
- Build and start all Docker services
- Initialize the PostgreSQL database
- Begin ingesting events with progress monitoring
- Handle failures and resume automatically
- Complete when all 3M events are ingested

## 📋 Requirements

- Docker & Docker Compose
- Your DataSync API key (90-minute validity from first use)

## 🏗️ Architecture

### Core Components

#### 1. **API Client** ([`src/api-client.ts`](packages/ingestion/src/api-client.ts))
- Handles all communication with DataSync API
- Implements intelligent rate limiting
- Automatically detects and respects rate limit headers
- Handles 429 and 5xx errors with exponential backoff
- Adjusts request timing based on remaining quota

#### 2. **Database Layer** ([`src/database.ts`](packages/ingestion/src/database.ts))
- PostgreSQL connection pooling for high throughput
- Bulk insert optimization (reduces DB round trips)
- Automatic schema initialization
- State persistence for resumability
- Duplicate prevention with ON CONFLICT

#### 3. **Worker Pool** ([`src/worker-pool.ts`](packages/ingestion/src/worker-pool.ts))
- Configurable concurrency (default: 10 workers)
- Sequential pagination (prevents cursor conflicts)
- Real-time progress tracking
- Automatic error recovery
- Graceful handling of cursor staleness

#### 4. **State Management** ([`schema.sql`](packages/ingestion/schema.sql))
- Tracks ingestion progress (cursor position, count)
- Enables resume after crashes or interruptions
- Prevents duplicate event ingestion
- Monitors completion status

### Data Flow

```
┌─────────────┐
│  API Client │ ──┐
└─────────────┘   │
                  ├──> Fetch Events (with pagination)
┌─────────────┐   │
│ Rate Limiter│ ──┘
└─────────────┘
       │
       ▼
┌─────────────┐
│ Worker Pool │ ──> Process batches concurrently
└─────────────┘
       │
       ▼
┌─────────────┐
│  Database   │ ──> Bulk insert + State tracking
└─────────────┘
```

## 🎯 Key Features

### ✅ Must-Have Features

- **TypeScript**: Fully typed codebase for reliability
- **PostgreSQL**: Optimized schema with indexes
- **Docker Compose**: Complete containerization
- **Error Handling**: Comprehensive error recovery
- **Rate Limiting**: Intelligent rate limit detection and handling
- **Resumability**: Crash-safe with state persistence

### ⚡ Optimization Features

- **High Throughput**: 
  - Bulk database inserts (batch size: 1000)
  - Configurable worker concurrency
  - Connection pooling
  - Sequential pagination (avoids cursor conflicts)
  
- **Progress Tracking**: 
  - Real-time event count
  - Events per minute metric
  - Active worker count
  - Elapsed time tracking

- **Health & Monitoring**:
  - PostgreSQL health checks
  - Graceful shutdown (SIGTERM/SIGINT)
  - Detailed logging
  - Error rate tracking

### 🎁 Nice-to-Have Features

- **Smart State Management**: Tracks cursor position and completion
- **Cursor Lifecycle**: Handles cursor staleness gracefully
- **Idempotent Inserts**: Duplicate detection prevents data corruption
- **API Exploration**: Auto-discovers API capabilities

## 📊 Database Schema

### `ingested_events`
Stores all event data with optimized indexes:
```sql
- id (PK): Unique event identifier
- event_type: Type of event
- timestamp: Event occurrence time
- user_id: Associated user
- session_id: Session identifier
- data: Full event payload (JSONB)
- ingested_at: When we stored it
- created_at: When event was created
```

### `ingestion_state`
Tracks progress for resumability:
```sql
- cursor: Current pagination position
- total_ingested: Events processed so far
- is_complete: Whether ingestion finished
- last_updated: State update timestamp
```

## ⚙️ Configuration

Edit `.env` to customize:

```bash
# Required: Your DataSync API key
TARGET_API_KEY=your_api_key_here

# Optional: Performance tuning
WORKER_CONCURRENCY=10    # Concurrent workers (1-20)
BATCH_SIZE=1000          # Events per API request (100-1000)
```

### Performance Tuning

- **Lower Concurrency** (1-5): More conservative, better for rate limits
- **Higher Concurrency** (10-20): Faster throughput if API allows
- **Batch Size**: Larger batches = fewer requests but more memory

## 🔍 API Discoveries

Through exploration and testing, we discovered:

1. **Rate Limits**: 
   - API uses `X-RateLimit-*` headers
   - Dynamic adjustment prevents 429 errors
   - Header-based auth (`X-API-Key`) preferred

2. **Pagination**:
   - Cursor-based pagination via `nextCursor` field
   - Cursors have a lifecycle (can become stale)
   - Sequential access is more reliable than parallel

3. **Response Format**:
   - Standard: `{ data: [], hasMore: bool, nextCursor: string }`
   - Timestamps may vary in format (handled with normalization)

4. **Optimization Hints**:
   - Larger batch sizes when rate limits allow
   - Response headers provide rate limit guidance
   - Sequential pagination avoids cursor conflicts

## 🚦 Running the Solution

### Standard Run
```bash
sh run-ingestion.sh
```

### Manual Docker Commands
```bash
# Start services
docker compose up -d --build

# View logs
docker logs -f assignment-ingestion

# Check progress
docker exec assignment-postgres psql -U postgres -d ingestion -c \
  "SELECT COUNT(*) FROM ingested_events;"

# Stop services
docker compose down
```

### Resume After Failure
The system automatically resumes from the last saved state. Just run:
```bash
sh run-ingestion.sh
```

## 📈 Expected Performance

Based on API limits and optimization:

- **Target**: 3,000,000 events
- **Throughput**: ~50,000-100,000 events/minute (depends on rate limits)
- **Estimated Time**: 30-60 minutes (varies by API quota)

The solution prioritizes **reliability** over speed while maximizing throughput within rate limits.

## 🐛 Troubleshooting

### Ingestion Stopped Unexpectedly
- **Solution**: Just run `sh run-ingestion.sh` again
- State is saved automatically, it will resume from where it stopped

### Rate Limited (429 Errors)
- **Solution**: System handles this automatically
- Waits for `Retry-After` duration before continuing
- Consider reducing `WORKER_CONCURRENCY`

### Database Connection Issues
- **Check**: Is PostgreSQL healthy?
```bash
docker exec assignment-postgres pg_isready -U postgres
```

### API Key Expired
- **Symptom**: 401 Unauthorized errors
- **Solution**: Get a new API key (90-minute validity from first use)
- Update `TARGET_API_KEY` in `.env`

## 🔐 Submitting Results

After successful ingestion, submit your results:

```bash
# Extract all event IDs
docker exec assignment-postgres psql -U postgres -d ingestion -t -c \
  "SELECT id FROM ingested_events ORDER BY id;" > event_ids.txt

# Submit to API
curl -X POST \
  -H "X-API-Key: YOUR_API_KEY" \
  -H "Content-Type: text/plain" \
  --data-binary @event_ids.txt \
  "http://datasync-dev-alb-101078500.us-east-1.elb.amazonaws.com/api/v1/submissions?github_repo=YOUR_GITHUB_REPO_URL"
```

## 🛠️ Development

### Project Structure
```
packages/ingestion/
├── src/
│   ├── index.ts          # Main entry point
│   ├── database.ts       # Database operations
│   ├── api-client.ts     # API communication
│   └── worker-pool.ts    # Concurrent processing
├── schema.sql            # Database schema
├── Dockerfile            # Container definition
├── package.json          # Node.js dependencies
└── tsconfig.json         # TypeScript config
```

### Local Development
```bash
cd packages/ingestion
npm install
npm run dev  # Requires local PostgreSQL
```

## 💭 What I Would Improve With More Time

1. **Advanced Monitoring**:
   - Prometheus metrics export
   - Grafana dashboards
   - Alert on error thresholds

2. **Testing**:
   - Unit tests for each component
   - Integration tests with mock API
   - Load testing for bottleneck identification

3. **Performance Optimizations**:
   - Parallel cursor management (multiple cursor tracks)
   - Connection pooling tuning
   - Memory profiling and optimization
   - Adaptive batch sizing based on API response times

4. **Operational Features**:
   - Health check endpoint
   - Admin API for pause/resume
   - Real-time web dashboard
   - Detailed metrics export

5. **Error Recovery**:
   - DLQ (Dead Letter Queue) for failed events
   - Retry with exponential backoff per event
   - Partial batch recovery

## 🏆 Design Decisions

### Why Sequential Pagination?
- Cursors can become stale if not used in order
- Simpler state management
- More reliable than parallel cursor management
- Still achieves high throughput with proper batching

### Why Bulk Inserts?
- Reduces database round trips by ~1000x
- Single transaction per batch
- Significant performance improvement
- Maintains data consistency

### Why TypeScript?
- Type safety catches bugs at compile time
- Better IDE support and developer experience
- Required by assignment specifications
- Excellent ecosystem for Node.js applications

## 📝 AI Tools Used

- **Claude (Anthropic)**: Architecture design, code generation, optimization suggestions
- **GitHub Copilot**: Code completion and pattern suggestions

These tools significantly accelerated development while maintaining code quality and best practices.

## 📄 License

MIT

---

**Built with ❤️ for the DataSync Challenge**
