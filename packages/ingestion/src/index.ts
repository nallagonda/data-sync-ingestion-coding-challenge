import * as dotenv from 'dotenv';
import { Database } from './database';
import { ApiClient } from './api-client';
import { WorkerPool } from './worker-pool';

// Load environment variables
dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@postgres:5432/ingestion';
const API_BASE_URL = process.env.API_BASE_URL || 'http://datasync-dev-alb-101078500.us-east-1.elb.amazonaws.com';
const API_KEY = process.env.TARGET_API_KEY || '';
const WORKER_CONCURRENCY = parseInt(process.env.WORKER_CONCURRENCY || '5');
const BATCH_SIZE = parseInt(process.env.BATCH_SIZE || '1000');

async function main() {
  console.log('============================================');
  console.log('DataSync Ingestion Service Starting');
  console.log('============================================');
  console.log(`API Base URL: ${API_BASE_URL}`);
  console.log(`Database: ${DATABASE_URL.replace(/:[^:@]+@/, ':****@')}`);
  console.log(`Concurrency: ${WORKER_CONCURRENCY}`);
  console.log(`Batch Size: ${BATCH_SIZE}`);
  console.log('============================================\n');

  if (!API_KEY) {
    console.error('ERROR: TARGET_API_KEY environment variable is required');
    process.exit(1);
  }

  // Initialize database
  const database = new Database(DATABASE_URL);
  
  try {
    console.log('Connecting to database...');
    await database.initialize();
    
    // Check actual event count in database
    const actualCount = await database.getEventCount();
    console.log(`Database contains: ${actualCount.toLocaleString()} events`);
    
    // Check current state
    const state = await database.getState();
    console.log(`State table shows: ${state.total_ingested.toLocaleString()} events ingested`);
    
    // Sync state with actual database count if there's a mismatch
    if (actualCount > 0 && actualCount !== state.total_ingested) {
      console.log(`Syncing state: Updating from ${state.total_ingested} to ${actualCount}`);
      await database.updateState(state.cursor, actualCount, state.is_complete);
    }
    
    if (state.is_complete && actualCount >= 3000000) {
      console.log(`\nIngestion already complete with ${actualCount.toLocaleString()} events!`);
      console.log('ingestion complete'); // This message is checked by run-ingestion.sh
      return;
    }

    // Initialize API client
    console.log('\nInitializing API client...');
    const apiClient = new ApiClient(API_BASE_URL, API_KEY);

    // Optional: Explore API for optimization hints
    try {
      await apiClient.exploreApi();
    } catch (error) {
      console.log('API exploration complete');
    }

    // Create worker pool and start ingestion
    console.log('\nStarting worker pool...\n');
    const workerPool = new WorkerPool(apiClient, database, WORKER_CONCURRENCY);

    // Handle graceful shutdown
    process.on('SIGTERM', async () => {
      console.log('\nReceived SIGTERM, gracefully shutting down...');
      workerPool.stop();
      await database.close();
      process.exit(0);
    });

    process.on('SIGINT', async () => {
      console.log('\nReceived SIGINT, gracefully shutting down...');
      workerPool.stop();
      await database.close();
      process.exit(0);
    });

    // Start ingestion
    await workerPool.ingest(state.cursor, BATCH_SIZE);

    // Final count
    const finalCount = await database.getEventCount();
    console.log(`Final event count in database: ${finalCount.toLocaleString()}`);

    // Close database connection
    await database.close();
    
    console.log('ingestion complete'); // This message is checked by run-ingestion.sh
    
  } catch (error) {
    console.error('Fatal error during ingestion:', error);
    await database.close();
    process.exit(1);
  }
}

// Run the application
main().catch((error) => {
  console.error('Unhandled error:', error);
  process.exit(1);
});
