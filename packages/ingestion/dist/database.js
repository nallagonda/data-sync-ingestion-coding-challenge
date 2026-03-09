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
exports.Database = void 0;
const pg_1 = require("pg");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
class Database {
    constructor(connectionString) {
        this.pool = new pg_1.Pool({
            connectionString,
            max: 20,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 10000,
        });
    }
    async initialize() {
        const client = await this.pool.connect();
        try {
            console.log('Initializing database schema...');
            const schema = fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf-8');
            await client.query(schema);
            console.log('Database schema initialized successfully');
        }
        finally {
            client.release();
        }
    }
    async getState() {
        const result = await this.pool.query('SELECT cursor, total_ingested, is_complete FROM ingestion_state ORDER BY id DESC LIMIT 1');
        if (result.rows.length === 0) {
            return { cursor: null, total_ingested: 0, is_complete: false };
        }
        return result.rows[0];
    }
    async updateState(cursor, totalIngested, isComplete = false) {
        await this.pool.query(`UPDATE ingestion_state 
       SET cursor = $1, total_ingested = $2, is_complete = $3, last_updated = CURRENT_TIMESTAMP
       WHERE id = (SELECT id FROM ingestion_state ORDER BY id DESC LIMIT 1)`, [cursor, totalIngested, isComplete]);
    }
    async batchInsertEvents(events) {
        if (events.length === 0)
            return 0;
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            // Build bulk insert query
            const values = [];
            const placeholders = [];
            events.forEach((event, idx) => {
                const offset = idx * 7;
                placeholders.push(`($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7})`);
                values.push(event.id, event.event_type || null, event.timestamp ? new Date(event.timestamp) : null, event.user_id || null, event.session_id || null, event.data ? JSON.stringify(event.data) : null, event.created_at ? new Date(event.created_at) : null);
            });
            const query = `
        INSERT INTO ingested_events (id, event_type, timestamp, user_id, session_id, data, created_at)
        VALUES ${placeholders.join(', ')}
        ON CONFLICT (id) DO NOTHING
      `;
            const result = await client.query(query, values);
            await client.query('COMMIT');
            return result.rowCount || 0;
        }
        catch (error) {
            await client.query('ROLLBACK');
            throw error;
        }
        finally {
            client.release();
        }
    }
    async getEventCount() {
        const result = await this.pool.query('SELECT COUNT(*) as count FROM ingested_events');
        return parseInt(result.rows[0].count);
    }
    async getAllEventIds() {
        const result = await this.pool.query('SELECT id FROM ingested_events ORDER BY id');
        return result.rows.map(row => row.id);
    }
    async close() {
        await this.pool.end();
    }
}
exports.Database = Database;
