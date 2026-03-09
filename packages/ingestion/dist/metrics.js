"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.metrics = exports.MetricsCollector = void 0;
const prom_client_1 = require("prom-client");
class MetricsCollector {
    constructor() {
        this.registry = new prom_client_1.Registry();
        // Initialize counters
        this.eventsIngested = new prom_client_1.Counter({
            name: 'ingestion_events_total',
            help: 'Total number of events ingested',
            registers: [this.registry],
        });
        this.apiRequests = new prom_client_1.Counter({
            name: 'ingestion_api_requests_total',
            help: 'Total number of API requests made',
            labelNames: ['status'],
            registers: [this.registry],
        });
        this.apiErrors = new prom_client_1.Counter({
            name: 'ingestion_api_errors_total',
            help: 'Total number of API errors',
            labelNames: ['type'],
            registers: [this.registry],
        });
        this.rateLimitHits = new prom_client_1.Counter({
            name: 'ingestion_rate_limit_hits_total',
            help: 'Total number of times rate limit was hit',
            registers: [this.registry],
        });
        this.dbInserts = new prom_client_1.Counter({
            name: 'ingestion_db_inserts_total',
            help: 'Total number of database inserts',
            registers: [this.registry],
        });
        this.dbErrors = new prom_client_1.Counter({
            name: 'ingestion_db_errors_total',
            help: 'Total number of database errors',
            registers: [this.registry],
        });
        // Initialize gauges
        this.activeWorkers = new prom_client_1.Gauge({
            name: 'ingestion_active_workers',
            help: 'Number of currently active workers',
            registers: [this.registry],
        });
        this.currentCursorAge = new prom_client_1.Gauge({
            name: 'ingestion_cursor_age_seconds',
            help: 'Age of current cursor in seconds',
            registers: [this.registry],
        });
        this.eventsPerSecond = new prom_client_1.Gauge({
            name: 'ingestion_events_per_second',
            help: 'Current ingestion rate in events per second',
            registers: [this.registry],
        });
        this.rateLimitRemaining = new prom_client_1.Gauge({
            name: 'ingestion_rate_limit_remaining',
            help: 'Remaining API rate limit quota',
            registers: [this.registry],
        });
        // Initialize histograms
        this.apiRequestDuration = new prom_client_1.Histogram({
            name: 'ingestion_api_request_duration_seconds',
            help: 'API request duration in seconds',
            buckets: [0.1, 0.5, 1, 2, 5, 10],
            registers: [this.registry],
        });
        this.dbInsertDuration = new prom_client_1.Histogram({
            name: 'ingestion_db_insert_duration_seconds',
            help: 'Database insert duration in seconds',
            buckets: [0.01, 0.05, 0.1, 0.5, 1, 2],
            registers: [this.registry],
        });
        this.batchSize = new prom_client_1.Histogram({
            name: 'ingestion_batch_size',
            help: 'Size of batches being processed',
            buckets: [10, 50, 100, 500, 1000, 5000],
            registers: [this.registry],
        });
    }
    getMetrics() {
        return this.registry.metrics();
    }
    getRegistry() {
        return this.registry;
    }
    // Helper methods for common metric patterns
    recordApiRequest(durationSeconds, status) {
        this.apiRequests.inc({ status });
        this.apiRequestDuration.observe(durationSeconds);
    }
    recordDbInsert(durationSeconds, eventCount) {
        this.dbInserts.inc();
        this.dbInsertDuration.observe(durationSeconds);
        this.eventsIngested.inc(eventCount);
        this.batchSize.observe(eventCount);
    }
    recordRateLimit(remaining) {
        this.rateLimitRemaining.set(remaining);
        if (remaining === 0) {
            this.rateLimitHits.inc();
        }
    }
    updateIngestionRate(eventsPerSecond) {
        this.eventsPerSecond.set(eventsPerSecond);
    }
    // Generate a summary report
    generateSummary() {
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
exports.MetricsCollector = MetricsCollector;
// Global metrics instance
exports.metrics = new MetricsCollector();
