import { Database } from '../../src/database';
import { Pool } from 'pg';

describe('Database Integration Tests', () => {
  let database: Database;
  const testConnectionString = process.env.TEST_DATABASE_URL || 
    'postgresql://postgres:postgres@localhost:5434/ingestion_test';

  beforeAll(async () => {
    database = new Database(testConnectionString);
    await database.initialize();
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    // Clean up test data
    const pool = new Pool({ connectionString: testConnectionString });
    await pool.query('TRUNCATE TABLE ingested_events, ingestion_state RESTART IDENTITY CASCADE');
    await pool.query('INSERT INTO ingestion_state (cursor, total_ingested, is_complete) VALUES (NULL, 0, FALSE)');
    await pool.end();
  });

  describe('Full Ingestion Flow', () => {
    it('should handle complete ingestion workflow', async () => {
      // Initial state
      const initialState = await database.getState();
      expect(initialState.cursor).toBeNull();
      expect(initialState.total_ingested).toBe(0);
      expect(initialState.is_complete).toBe(false);

      // Insert first batch
      const batch1 = [
        { id: 'event-1', event_type: 'click', timestamp: '2024-01-01T00:00:00Z' },
        { id: 'event-2', event_type: 'view', timestamp: '2024-01-01T00:01:00Z' },
      ];
      await database.batchInsertEvents(batch1);
      await database.updateState('cursor-1', 2, false);

      // Verify state after first batch
      let state = await database.getState();
      expect(state.cursor).toBe('cursor-1');
      expect(state.total_ingested).toBe(2);
      expect(state.is_complete).toBe(false);

      // Insert second batch
      const batch2 = [
        { id: 'event-3', event_type: 'scroll', timestamp: '2024-01-01T00:02:00Z' },
      ];
      await database.batchInsertEvents(batch2);
      await database.updateState('cursor-2', 3, true);

      // Verify final state
      state = await database.getState();
      expect(state.cursor).toBe('cursor-2');
      expect(state.total_ingested).toBe(3);
      expect(state.is_complete).toBe(true);

      // Verify event count
      const count = await database.getEventCount();
      expect(count).toBe(3);
    });

    it('should handle duplicate events with ON CONFLICT', async () => {
      const events = [
        { id: 'dup-1', event_type: 'click' },
        { id: 'dup-2', event_type: 'view' },
      ];

      // Insert first time
      const inserted1 = await database.batchInsertEvents(events);
      expect(inserted1).toBe(2);

      // Insert same events again (should be skipped)
      const inserted2 = await database.batchInsertEvents(events);
      expect(inserted2).toBe(0);

      // Verify count
      const count = await database.getEventCount();
      expect(count).toBe(2);
    });

    it('should handle resumable ingestion after simulated crash', async () => {
      // Simulate partial ingestion
      const batch1 = [
        { id: 'resume-1', event_type: 'click' },
        { id: 'resume-2', event_type: 'view' },
      ];
      await database.batchInsertEvents(batch1);
      await database.updateState('resume-cursor', 2, false);

      // Simulate restart - get saved state
      const savedState = await database.getState();
      expect(savedState.cursor).toBe('resume-cursor');
      expect(savedState.total_ingested).toBe(2);

      // Continue from saved cursor
      const batch2 = [
        { id: 'resume-3', event_type: 'scroll' },
      ];
      await database.batchInsertEvents(batch2);
      await database.updateState(null, 3, true);

      // Verify completion
      const finalCount = await database.getEventCount();
      expect(finalCount).toBe(3);
    });
  });

  describe('Performance', () => {
    it('should handle large batch inserts efficiently', async () => {
      const largeBatch = [];
      for (let i = 0; i < 1000; i++) {
        largeBatch.push({
          id: `perf-${i}`,
          event_type: 'test',
          timestamp: new Date().toISOString(),
        });
      }

      const startTime = Date.now();
      await database.batchInsertEvents(largeBatch);
      const endTime = Date.now();

      const duration = endTime - startTime;
      console.log(`Inserted 1000 events in ${duration}ms`);

      // Should complete in reasonable time (< 5 seconds)
      expect(duration).toBeLessThan(5000);

      const count = await database.getEventCount();
      expect(count).toBe(1000);
    });
  });
});
