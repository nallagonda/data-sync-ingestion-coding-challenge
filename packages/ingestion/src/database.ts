import { Pool, PoolClient } from 'pg';
import * as fs from 'fs';
import * as path from 'path';

export interface Event {
  id: string;
  event_type?: string;
  timestamp?: string;
  user_id?: string;
  session_id?: string;
  data?: any;
  created_at?: string;
}

export interface IngestionState {
  cursor: string | null;
  total_ingested: number;
  is_complete: boolean;
}

export class Database {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
  }

  async initialize(): Promise<void> {
    const client = await this.pool.connect();
    try {
      console.log('Initializing database schema...');
      const schema = fs.readFileSync(
        path.join(__dirname, '../schema.sql'),
        'utf-8'
      );
      await client.query(schema);
      console.log('Database schema initialized successfully');
    } finally {
      client.release();
    }
  }

  async getState(): Promise<IngestionState> {
    const result = await this.pool.query(
      'SELECT cursor, total_ingested, is_complete FROM ingestion_state ORDER BY id DESC LIMIT 1'
    );
    
    if (result.rows.length === 0) {
      return { cursor: null, total_ingested: 0, is_complete: false };
    }
    
    return result.rows[0];
  }

  async updateState(cursor: string | null, totalIngested: number, isComplete: boolean = false): Promise<void> {
    await this.pool.query(
      `UPDATE ingestion_state 
       SET cursor = $1, total_ingested = $2, is_complete = $3, last_updated = CURRENT_TIMESTAMP
       WHERE id = (SELECT id FROM ingestion_state ORDER BY id DESC LIMIT 1)`,
      [cursor, totalIngested, isComplete]
    );
  }

  async batchInsertEvents(events: Event[]): Promise<number> {
    if (events.length === 0) return 0;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Build bulk insert query
      const values: any[] = [];
      const placeholders: string[] = [];
      
      events.forEach((event, idx) => {
        const offset = idx * 7;
        placeholders.push(
          `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7})`
        );
        values.push(
          event.id,
          event.event_type || null,
          event.timestamp ? new Date(event.timestamp) : null,
          event.user_id || null,
          event.session_id || null,
          event.data ? JSON.stringify(event.data) : null,
          event.created_at ? new Date(event.created_at) : null
        );
      });

      const query = `
        INSERT INTO ingested_events (id, event_type, timestamp, user_id, session_id, data, created_at)
        VALUES ${placeholders.join(', ')}
        ON CONFLICT (id) DO NOTHING
      `;

      const result = await client.query(query, values);
      await client.query('COMMIT');
      
      return result.rowCount || 0;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getEventCount(): Promise<number> {
    const result = await this.pool.query('SELECT COUNT(*) as count FROM ingested_events');
    return parseInt(result.rows[0].count);
  }

  async getAllEventIds(): Promise<string[]> {
    const result = await this.pool.query('SELECT id FROM ingested_events ORDER BY id');
    return result.rows.map(row => row.id);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
