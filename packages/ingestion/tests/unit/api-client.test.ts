import axios from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { ApiClient } from '../../src/api-client';

describe('ApiClient', () => {
  let apiClient: ApiClient;
  let mockAxios: MockAdapter;
  const baseUrl = 'http://test-api.com';
  const apiKey = 'test-key';

  beforeEach(() => {
    apiClient = new ApiClient(baseUrl, apiKey);
    mockAxios = new MockAdapter(axios);
  });

  afterEach(() => {
    mockAxios.restore();
  });

  describe('fetchEvents', () => {
    it('should fetch events successfully', async () => {
      const mockResponse = {
        data: [
          { id: '1', event_type: 'click', timestamp: '2024-01-01T00:00:00Z' },
          { id: '2', event_type: 'view', timestamp: '2024-01-01T00:01:00Z' },
        ],
        hasMore: true,
        nextCursor: 'next-cursor-123',
      };

      mockAxios.onGet('/api/v1/events').reply(200, mockResponse);

      const result = await apiClient.fetchEvents();

      expect(result.data).toHaveLength(2);
      expect(result.hasMore).toBe(true);
      expect(result.nextCursor).toBe('next-cursor-123');
    });

    it('should handle cursor pagination', async () => {
      const cursor = 'test-cursor';
      const mockResponse = {
        data: [{ id: '3', event_type: 'scroll' }],
        hasMore: false,
      };

      mockAxios.onGet('/api/v1/events', { params: { cursor, limit: 1000 } })
        .reply(200, mockResponse);

      const result = await apiClient.fetchEvents(cursor);

      expect(result.data).toHaveLength(1);
      expect(result.hasMore).toBe(false);
    });

    it('should respect rate limits from headers', async () => {
      const mockResponse = {
        data: [],
        hasMore: false,
      };

      mockAxios.onGet('/api/v1/events').reply(200, mockResponse, {
        'x-ratelimit-limit': '100',
        'x-ratelimit-remaining': '50',
        'x-ratelimit-reset': '1234567890',
      });

      await apiClient.fetchEvents();

      const rateLimitInfo = apiClient.getRateLimitInfo();
      expect(rateLimitInfo).not.toBeNull();
      expect(rateLimitInfo?.limit).toBe(100);
      expect(rateLimitInfo?.remaining).toBe(50);
    });

    it('should handle 429 rate limit errors with retry', async () => {
      const mockResponse = { data: [{ id: '1' }], hasMore: false };

      mockAxios
        .onGet('/api/v1/events')
        .replyOnce(429, { error: 'Too Many Requests' }, { 'retry-after': '1' })
        .onGet('/api/v1/events')
        .reply(200, mockResponse);

      const result = await apiClient.fetchEvents();

      expect(result.data).toHaveLength(1);
      expect(mockAxios.history.get.length).toBe(2);
    });

    it('should handle 500 server errors with retry', async () => {
      const mockResponse = { data: [{ id: '1' }], hasMore: false };

      mockAxios
        .onGet('/api/v1/events')
        .replyOnce(500, { error: 'Internal Server Error' })
        .onGet('/api/v1/events')
        .reply(200, mockResponse);

      const result = await apiClient.fetchEvents();

      expect(result.data).toHaveLength(1);
      expect(mockAxios.history.get.length).toBe(2);
    });

    it('should throw error for non-retryable errors', async () => {
      mockAxios.onGet('/api/v1/events').reply(401, { error: 'Unauthorized' });

      await expect(apiClient.fetchEvents()).rejects.toThrow();
    });
  });

  describe('Rate Limiting', () => {
    it('should adjust request interval based on remaining quota', async () => {
      const lowQuotaResponse = {
        data: [],
        hasMore: false,
      };

      mockAxios.onGet('/api/v1/events').reply(200, lowQuotaResponse, {
        'x-ratelimit-limit': '100',
        'x-ratelimit-remaining': '5', // Low remaining
      });

      await apiClient.fetchEvents();

      const rateLimitInfo = apiClient.getRateLimitInfo();
      expect(rateLimitInfo?.remaining).toBe(5);
    });
  });
});
