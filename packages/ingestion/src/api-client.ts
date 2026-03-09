import axios, { AxiosInstance, AxiosError } from 'axios';
import { Event } from './database';

export interface ApiResponse {
  data: Event[];
  hasMore: boolean;
  nextCursor?: string;
  cursor?: string;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  reset: number;
}

export class ApiClient {
  private client: AxiosInstance;
  private apiKey: string;
  private baseUrl: string;
  private rateLimitInfo: RateLimitInfo | null = null;
  private lastRequestTime: number = 0;
  private minRequestInterval: number = 100; // Minimal interval for burst phase
  private retryCount: number = 0;
  private maxRetries: number = 10;
  private burstRequestCount: number = 0;
  private maxBurstRequests: number = 8; // Burst 8 requests then pause

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    this.client = axios.create({
      baseURL: baseUrl,
      timeout: 30000,
      headers: {
        'X-API-Key': apiKey,
        'Accept': 'application/json',
      },
    });
  }

  private async respectRateLimit(): Promise<void> {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    
    // Proactive Rate Limit Management: Check if we need to pause before next burst
    if (this.burstRequestCount >= this.maxBurstRequests) {
      console.log(`[Burst Limit] Completed ${this.burstRequestCount} requests. Pausing for rate limit reset...`);
      const waitTime = this.rateLimitInfo?.reset ? this.rateLimitInfo.reset * 1000 : 12000; // Default 12s
      console.log(`[Pause Phase] Waiting ${Math.round(waitTime / 1000)}s for full rate limit reset`);
      await new Promise(resolve => setTimeout(resolve, waitTime));
      this.burstRequestCount = 0;
      console.log(`[Burst Phase] Rate limit reset. Starting new burst phase...`);
    }
    
    // Proactive check: If remaining requests low, wait for reset
    if (this.rateLimitInfo && this.rateLimitInfo.remaining <= 1) {
      const resetWait = this.rateLimitInfo.reset * 1000;
      console.log(`[Proactive] Only ${this.rateLimitInfo.remaining} requests remaining. Waiting ${this.rateLimitInfo.reset}s for reset...`);
      await new Promise(resolve => setTimeout(resolve, resetWait));
      this.burstRequestCount = 0; // Reset burst counter after proactive wait
    }
    
    // Minimal interval between requests in burst phase
    if (timeSinceLastRequest < this.minRequestInterval) {
      await new Promise(resolve =>
        setTimeout(resolve, this.minRequestInterval - timeSinceLastRequest)
      );
    }
    
    this.lastRequestTime = Date.now();
  }

  private updateRateLimitInfo(headers: any): void {
    if (headers['x-ratelimit-limit']) {
      this.rateLimitInfo = {
        limit: parseInt(headers['x-ratelimit-limit']),
        remaining: parseInt(headers['x-ratelimit-remaining'] || '0'),
        reset: parseInt(headers['x-ratelimit-reset'] || '0'),
      };

      // Adjust request interval based on remaining requests
      if (this.rateLimitInfo.remaining < 10) {
        this.minRequestInterval = 1000; // Slow down significantly
      } else if (this.rateLimitInfo.remaining < 50) {
        this.minRequestInterval = 500;
      } else {
        this.minRequestInterval = 100;
      }
    }
  }

  async fetchEvents(cursor?: string, limit: number = 1000): Promise<ApiResponse> {
    await this.respectRateLimit();

    try {
      const params: any = { limit };
      if (cursor) {
        params.cursor = cursor;
      }

      console.log(`[API] Fetching events with cursor: ${cursor || 'null'}, limit: ${limit}`);
      const response = await this.client.get('/api/v1/events', { params });
      
      this.updateRateLimitInfo(response.headers);

      // Handle pagination object structure
      const pagination = response.data.pagination || {};
      const hasMore = pagination.hasMore || response.data.hasMore || false;
      const nextCursor = pagination.nextCursor || response.data.nextCursor || response.data.cursor;
      const dataCount = response.data.data?.length || 0;

      console.log(`[API] Response: ${dataCount} events, hasMore: ${hasMore}, nextCursor: ${nextCursor || 'null'}`);

      // Debug logging to understand stuck cursor issue
      if (!nextCursor && hasMore) {
        console.log('WARNING: API says hasMore=true but no nextCursor provided!');
        console.log('Response structure:', JSON.stringify({
          hasMore,
          pagination,
          dataLength: dataCount,
          responsePaginationKeys: Object.keys(pagination),
          responseDataKeys: Object.keys(response.data).filter(k => k !== 'data')
        }));
      }
      
      if (dataCount === 0 && hasMore) {
        console.log('WARNING: API returned 0 events but hasMore=true');
      }

      // Reset retry count on successful response and increment burst counter
      this.retryCount = 0;
      this.burstRequestCount++;
      console.log(`[Burst Progress] Request ${this.burstRequestCount}/${this.maxBurstRequests} completed successfully`);

      return {
        data: response.data.data || [],
        hasMore: hasMore,
        nextCursor: nextCursor,
      };
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const axiosError = error as AxiosError;
        
        // Handle rate limiting with exponential backoff
        if (axiosError.response?.status === 429) {
          this.retryCount++;
          
          // Log response headers for debugging
          console.log('Rate Limit Response Headers:', JSON.stringify({
            'retry-after': axiosError.response.headers['retry-after'],
            'x-ratelimit-limit': axiosError.response.headers['x-ratelimit-limit'],
            'x-ratelimit-remaining': axiosError.response.headers['x-ratelimit-remaining'],
            'x-ratelimit-reset': axiosError.response.headers['x-ratelimit-reset'],
            'date': axiosError.response.headers['date'],
            'all-headers': axiosError.response.headers
          }, null, 2));
          
          const retryAfter = parseInt(axiosError.response.headers['retry-after'] || '5');
          // Exponential backoff: 2^retryCount * baseDelay, capped at retry-after header or 60s
          const exponentialDelay = Math.pow(2, Math.min(this.retryCount, 6)) * 1000; // Max 64 seconds from exponential
          const backoffTime = Math.min(Math.max(retryAfter * 1000, exponentialDelay), 60000);
          console.log(`Rate limited (attempt ${this.retryCount}). Waiting ${Math.round(backoffTime / 1000)} seconds...`);
          await new Promise(resolve => setTimeout(resolve, backoffTime));
          
          if (this.retryCount >= this.maxRetries) {
            console.error(`Max retries (${this.maxRetries}) reached. Resetting retry count.`);
            this.retryCount = 0;
            // Wait longer before trying again
            await new Promise(resolve => setTimeout(resolve, 30000));
          }
          
          return this.fetchEvents(cursor, limit);
        }

        // Handle server errors with retry
        if (axiosError.response?.status && axiosError.response.status >= 500) {
          console.log(`Server error (${axiosError.response.status}). Retrying in 5 seconds...`);
          await new Promise(resolve => setTimeout(resolve, 5000));
          return this.fetchEvents(cursor, limit);
        }

        console.error('API Error:', {
          status: axiosError.response?.status,
          data: axiosError.response?.data,
          message: axiosError.message,
        });
      }
      throw error;
    }
  }

  getRateLimitInfo(): RateLimitInfo | null {
    return this.rateLimitInfo;
  }

  // Method to discover faster endpoints or alternative methods
  async exploreApi(): Promise<void> {
    console.log('Exploring API capabilities...');
    
    // Check for bulk endpoints
    try {
      const bulkResponse = await this.client.get('/api/v1/events/bulk');
      console.log('Bulk endpoint available:', bulkResponse.status);
    } catch (error) {
      // Bulk endpoint not available
    }

    // Check headers for hints
    try {
      const response = await this.client.get('/api/v1/events', { 
        params: { limit: 1 } 
      });
      console.log('Response headers:', response.headers);
    } catch (error) {
      // Ignore
    }
  }
}
