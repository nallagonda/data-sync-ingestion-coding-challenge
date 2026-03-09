"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiClient = void 0;
const axios_1 = __importDefault(require("axios"));
class ApiClient {
    constructor(baseUrl, apiKey) {
        this.rateLimitInfo = null;
        this.lastRequestTime = 0;
        this.minRequestInterval = 100; // Start with 100ms between requests
        this.baseUrl = baseUrl;
        this.apiKey = apiKey;
        this.client = axios_1.default.create({
            baseURL: baseUrl,
            timeout: 30000,
            headers: {
                'X-API-Key': apiKey,
                'Accept': 'application/json',
            },
        });
    }
    async respectRateLimit() {
        const now = Date.now();
        const timeSinceLastRequest = now - this.lastRequestTime;
        if (timeSinceLastRequest < this.minRequestInterval) {
            await new Promise(resolve => setTimeout(resolve, this.minRequestInterval - timeSinceLastRequest));
        }
        this.lastRequestTime = Date.now();
    }
    updateRateLimitInfo(headers) {
        if (headers['x-ratelimit-limit']) {
            this.rateLimitInfo = {
                limit: parseInt(headers['x-ratelimit-limit']),
                remaining: parseInt(headers['x-ratelimit-remaining'] || '0'),
                reset: parseInt(headers['x-ratelimit-reset'] || '0'),
            };
            // Adjust request interval based on remaining requests
            if (this.rateLimitInfo.remaining < 10) {
                this.minRequestInterval = 1000; // Slow down significantly
            }
            else if (this.rateLimitInfo.remaining < 50) {
                this.minRequestInterval = 500;
            }
            else {
                this.minRequestInterval = 100;
            }
        }
    }
    async fetchEvents(cursor, limit = 1000) {
        await this.respectRateLimit();
        try {
            const params = { limit };
            if (cursor) {
                params.cursor = cursor;
            }
            const response = await this.client.get('/api/v1/events', { params });
            this.updateRateLimitInfo(response.headers);
            return {
                data: response.data.data || [],
                hasMore: response.data.hasMore || false,
                nextCursor: response.data.nextCursor || response.data.cursor,
            };
        }
        catch (error) {
            if (axios_1.default.isAxiosError(error)) {
                const axiosError = error;
                // Handle rate limiting
                if (axiosError.response?.status === 429) {
                    const retryAfter = parseInt(axiosError.response.headers['retry-after'] || '60');
                    console.log(`Rate limited. Waiting ${retryAfter} seconds...`);
                    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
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
    getRateLimitInfo() {
        return this.rateLimitInfo;
    }
    // Method to discover faster endpoints or alternative methods
    async exploreApi() {
        console.log('Exploring API capabilities...');
        // Check for bulk endpoints
        try {
            const bulkResponse = await this.client.get('/api/v1/events/bulk');
            console.log('Bulk endpoint available:', bulkResponse.status);
        }
        catch (error) {
            // Bulk endpoint not available
        }
        // Check headers for hints
        try {
            const response = await this.client.get('/api/v1/events', {
                params: { limit: 1 }
            });
            console.log('Response headers:', response.headers);
        }
        catch (error) {
            // Ignore
        }
    }
}
exports.ApiClient = ApiClient;
