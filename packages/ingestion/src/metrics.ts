import { Registry, Counter, Gauge, Histogram } from 'prom-client';

export class MetricsCollector {
  private registry: Registry;
  
  // Counters
  public readonly eventsIngested: Counter;
  public readonly apiRequests: Counter;
  public readonly apiErrors: Counter;
  public readonly rateLimitHits: Counter;
  public readonly dbInserts: Counter;
  public readonly dbErrors: Counter;
  
  // Gauges
  public readonly activeWorkers: Gauge;
  public readonly currentCursorAge: Gauge;
  public readonly eventsPerSecond: Gauge;
  public readonly rateLimitRemaining: Gauge;
  
  // Histograms
  public readonly apiRequestDuration: Histogram;
  public readonly dbInsertDuration: Histogram;
  public readonly batchSize: Histogram;

  constructor() {
    this.registry = new Registry();
    
    // Initialize counters
    this.eventsIngested = new Counter({
      name: 'ingestion_events_total',
      help: 'Total number of events ingested',
      registers: [this.registry],
    });
    
    this.apiRequests = new Counter({
      name: 'ingestion_api_requests_total',
      help: 'Total number of API requests made',
      labelNames: ['status'],
      registers: [this.registry],
    });
    
    this.apiErrors = new Counter({
      name: 'ingestion_api_errors_total',
      help: 'Total number of API errors',
      labelNames: ['type'],
      registers: [this.registry],
    });
    
    this.rateLimitHits = new Counter({
      name: 'ingestion_rate_limit_hits_total',
      help: 'Total number of times rate limit was hit',
      registers: [this.registry],
    });
    
    this.dbInserts = new Counter({
      name: 'ingestion_db_inserts_total',
      help: 'Total number of database inserts',
      registers: [this.registry],
    });
    
    this.dbErrors = new Counter({
      name: 'ingestion_db_errors_total',
      help: 'Total number of database errors',
      registers: [this.registry],
    });
    
    // Initialize gauges
    this.activeWorkers = new Gauge({
      name: 'ingestion_active_workers',
      help: 'Number of currently active workers',
      registers: [this.registry],
    });
    
    this.currentCursorAge = new Gauge({
      name: 'ingestion_cursor_age_seconds',
      help: 'Age of current cursor in seconds',
      registers: [this.registry],
    });
    
    this.eventsPerSecond = new Gauge({
      name: 'ingestion_events_per_second',
      help: 'Current ingestion rate in events per second',
      registers: [this.registry],
    });
    
    this.rateLimitRemaining = new Gauge({
      name: 'ingestion_rate_limit_remaining',
      help: 'Remaining API rate limit quota',
      registers: [this.registry],
    });
    
    // Initialize histograms
    this.apiRequestDuration = new Histogram({
      name: 'ingestion_api_request_duration_seconds',
      help: 'API request duration in seconds',
      buckets: [0.1, 0.5, 1, 2, 5, 10],
      registers: [this.registry],
    });
    
    this.dbInsertDuration = new Histogram({
      name: 'ingestion_db_insert_duration_seconds',
      help: 'Database insert duration in seconds',
      buckets: [0.01, 0.05, 0.1, 0.5, 1, 2],
      registers: [this.registry],
    });
    
    this.batchSize = new Histogram({
      name: 'ingestion_batch_size',
      help: 'Size of batches being processed',
      buckets: [10, 50, 100, 500, 1000, 5000],
      registers: [this.registry],
    });
  }

  getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  getRegistry(): Registry {
    return this.registry;
  }

  // Helper methods for common metric patterns
  recordApiRequest(durationSeconds: number, status: 'success' | 'error'): void {
    this.apiRequests.inc({ status });
    this.apiRequestDuration.observe(durationSeconds);
  }

  recordDbInsert(durationSeconds: number, eventCount: number): void {
    this.dbInserts.inc();
    this.dbInsertDuration.observe(durationSeconds);
    this.eventsIngested.inc(eventCount);
    this.batchSize.observe(eventCount);
  }

  recordRateLimit(remaining: number): void {
    this.rateLimitRemaining.set(remaining);
    if (remaining === 0) {
      this.rateLimitHits.inc();
    }
  }

  updateIngestionRate(eventsPerSecond: number): void {
    this.eventsPerSecond.set(eventsPerSecond);
  }

  // Generate a summary report
  generateSummary(): string {
    return `
╔════════════════════════════════════════════════╗
║        Ingestion Metrics Summary              ║
╠════════════════════════════════════════════════╣
║ Metrics collection enabled                    ║
║ See prometheus metrics for details            ║
╚════════════════════════════════════════════════╝
    `.trim();
  }
}

// Global metrics instance
export const metrics = new MetricsCollector();
