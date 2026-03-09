"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkerPool = void 0;
class WorkerPool {
    constructor(apiClient, database, concurrency = 10) {
        this.totalProcessed = 0;
        this.startTime = Date.now();
        this.isRunning = false;
        this.pendingBatches = [];
        this.apiClient = apiClient;
        this.database = database;
        this.concurrency = concurrency;
    }
    async processBatch(cursor, batchSize) {
        const response = await this.apiClient.fetchEvents(cursor || undefined, batchSize);
        if (response.data.length > 0) {
            await this.database.batchInsertEvents(response.data);
        }
        return {
            nextCursor: response.nextCursor || null,
            hasMore: response.hasMore,
            count: response.data.length,
        };
    }
    logProgress(eventsInBatch) {
        this.totalProcessed += eventsInBatch;
        const elapsedSeconds = (Date.now() - this.startTime) / 1000;
        const eventsPerSecond = Math.round(this.totalProcessed / elapsedSeconds);
        const eventsPerMinute = eventsPerSecond * 60;
        console.log(`[Progress] Total: ${this.totalProcessed.toLocaleString()} | ` +
            `Rate: ${eventsPerMinute.toLocaleString()} events/min | ` +
            `Elapsed: ${Math.round(elapsedSeconds)}s`);
    }
    async ingest(startCursor = null, batchSize = 1000) {
        this.isRunning = true;
        this.startTime = Date.now();
        console.log('Starting high-performance ingestion...');
        console.log(`Batch Size: ${batchSize}`);
        // Load initial state
        const state = await this.database.getState();
        this.totalProcessed = state.total_ingested;
        if (state.is_complete) {
            console.log('Ingestion already complete!');
            return;
        }
        let currentCursor = state.cursor || startCursor;
        if (currentCursor) {
            console.log(`Resuming from saved cursor`);
        }
        let hasMore = true;
        let consecutiveErrors = 0;
        const maxConsecutiveErrors = 10;
        let saveStateCounter = 0;
        while (hasMore && this.isRunning) {
            try {
                const result = await this.processBatch(currentCursor, batchSize);
                if (result.count > 0) {
                    this.logProgress(result.count);
                    currentCursor = result.nextCursor;
                    hasMore = result.hasMore;
                    consecutiveErrors = 0;
                    // Save state periodically (every 10 batches) for resumability
                    saveStateCounter++;
                    if (saveStateCounter % 10 === 0) {
                        await this.database.updateState(currentCursor, this.totalProcessed, !hasMore);
                    }
                }
                else {
                    hasMore = false;
                }
            }
            catch (error) {
                consecutiveErrors++;
                console.error(`Error processing batch (attempt ${consecutiveErrors}):`, error);
                if (consecutiveErrors >= maxConsecutiveErrors) {
                    console.error(`Too many consecutive errors. Saving state and stopping.`);
                    await this.database.updateState(currentCursor, this.totalProcessed, false);
                    throw error;
                }
                // Brief wait before retry
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }
        // Final state save
        await this.database.updateState(currentCursor, this.totalProcessed, true);
        const totalTime = (Date.now() - this.startTime) / 1000;
        const avgRate = Math.round(this.totalProcessed / totalTime);
        console.log('\n============================================');
        console.log('INGESTION COMPLETE!');
        console.log(`Total events: ${this.totalProcessed.toLocaleString()}`);
        console.log(`Time taken: ${Math.round(totalTime / 60)} minutes ${Math.round(totalTime % 60)} seconds`);
        console.log(`Average rate: ${avgRate} events/second (${avgRate * 60} events/min)`);
        console.log('============================================\n');
    }
    stop() {
        this.isRunning = false;
        console.log('Stopping ingestion...');
    }
}
exports.WorkerPool = WorkerPool;
