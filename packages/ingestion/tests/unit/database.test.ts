import { Database, Event } from '../../src/database';

// Mock pg module
jest.mock('pg', () => {
  const mPool = {
    connect: jest.fn(),
    query: jest.fn(),
    end: jest.fn(),
  };
  return { Pool: jest.fn(() => mPool) };
});

describe('Database', () => {
  let database: Database;
  const connectionString = 'postgresql://test:test@localhost:5432/test';

  beforeEach(() => {
    database = new Database(connectionString);
  });

  describe('getState', () => {
    it('should return default state when no state exists', async () => {
      const mockQuery = jest.fn().mockResolvedValue({ rows: [] });
      (database as any).pool.query = mockQuery;

      const state = await database.getState();

      expect(state.cursor).toBeNull();
      expect(state.total_ingested).toBe(0);
      expect(state.is_complete).toBe(false);
    });

    it('should return saved state', async () => {
      const mockState = {
        cursor: 'test-cursor',
        total_ingested: 1000,
        is_complete: false,
      };
      const mockQuery = jest.fn().mockResolvedValue({ rows: [mockState] });
      (database as any).pool.query = mockQuery;

      const state = await database.getState();

      expect(state.cursor).toBe('test-cursor');
      expect(state.total_ingested).toBe(1000);
      expect(state.is_complete).toBe(false);
    });
  });

  describe('batchInsertEvents', () => {
    it('should insert events in bulk', async () => {
      const events: Event[] = [
        { id: '1', event_type: 'click', timestamp: '2024-01-01T00:00:00Z' },
        { id: '2', event_type: 'view', timestamp: '2024-01-01T00:01:00Z' },
      ];

      const mockClient = {
        query: jest.fn()
          .mockResolvedValueOnce({}) // BEGIN
          .mockResolvedValueOnce({ rowCount: 2 }) // INSERT
          .mockResolvedValueOnce({}), // COMMIT
        release: jest.fn(),
      };

      (database as any).pool.connect = jest.fn().mockResolvedValue(mockClient);

      const inserted = await database.batchInsertEvents(events);

      expect(inserted).toBe(2);
      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('should rollback on error', async () => {
      const events: Event[] = [
        { id: '1', event_type: 'click' },
      ];

      const mockClient = {
        query: jest.fn()
          .mockResolvedValueOnce({}) // BEGIN
          .mockRejectedValueOnce(new Error('Insert failed')) // INSERT
          .mockResolvedValueOnce({}), // ROLLBACK
        release: jest.fn(),
      };

      (database as any).pool.connect = jest.fn().mockResolvedValue(mockClient);

      await expect(database.batchInsertEvents(events)).rejects.toThrow('Insert failed');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('should return 0 for empty event array', async () => {
      const inserted = await database.batchInsertEvents([]);
      expect(inserted).toBe(0);
    });
  });

  describe('updateState', () => {
    it('should update ingestion state', async () => {
      const mockQuery = jest.fn().mockResolvedValue({});
      (database as any).pool.query = mockQuery;

      await database.updateState('new-cursor', 2000, false);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE ingestion_state'),
        ['new-cursor', 2000, false]
      );
    });
  });

  describe('getEventCount', () => {
    it('should return event count', async () => {
      const mockQuery = jest.fn().mockResolvedValue({ rows: [{ count: '3000' }] });
      (database as any).pool.query = mockQuery;

      const count = await database.getEventCount();

      expect(count).toBe(3000);
    });
  });
});
