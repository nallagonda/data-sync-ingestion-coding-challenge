"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv = __importStar(require("dotenv"));
const database_1 = require("./database");
const api_client_1 = require("./api-client");
const worker_pool_1 = require("./worker-pool");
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
    const database = new database_1.Database(DATABASE_URL);
    try {
        console.log('Connecting to database...');
        await database.initialize();
        // Check current state
        const state = await database.getState();
        console.log(`Current state: ${state.total_ingested.toLocaleString()} events ingested`);
        if (state.is_complete) {
            const count = await database.getEventCount();
            console.log(`\nIngestion already complete with ${count.toLocaleString()} events!`);
            console.log('ingestion complete'); // This message is checked by run-ingestion.sh
            return;
        }
        // Initialize API client
        console.log('\nInitializing API client...');
        const apiClient = new api_client_1.ApiClient(API_BASE_URL, API_KEY);
        // Optional: Explore API for optimization hints
        try {
            await apiClient.exploreApi();
        }
        catch (error) {
            console.log('API exploration complete');
        }
        // Create worker pool and start ingestion
        console.log('\nStarting worker pool...\n');
        const workerPool = new worker_pool_1.WorkerPool(apiClient, database, WORKER_CONCURRENCY);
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
    }
    catch (error) {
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
