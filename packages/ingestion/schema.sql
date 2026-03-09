-- Create the events table
CREATE TABLE IF NOT EXISTS ingested_events (
    id VARCHAR(255) PRIMARY KEY,
    event_type VARCHAR(255),
    timestamp TIMESTAMP WITH TIME ZONE,
    user_id VARCHAR(255),
    session_id VARCHAR(255),
    data JSONB,
    ingested_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP WITH TIME ZONE
);

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_events_timestamp ON ingested_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_events_user_id ON ingested_events(user_id);
CREATE INDEX IF NOT EXISTS idx_events_type ON ingested_events(event_type);
CREATE INDEX IF NOT EXISTS idx_events_ingested_at ON ingested_events(ingested_at);

-- Create ingestion state table for resumability
CREATE TABLE IF NOT EXISTS ingestion_state (
    id SERIAL PRIMARY KEY,
    cursor VARCHAR(500),
    total_ingested BIGINT DEFAULT 0,
    last_updated TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    is_complete BOOLEAN DEFAULT FALSE
);

-- Insert initial state if not exists
INSERT INTO ingestion_state (cursor, total_ingested, is_complete)
SELECT NULL, 0, FALSE
WHERE NOT EXISTS (SELECT 1 FROM ingestion_state);

-- Create a table for tracking cursors to avoid staleness
CREATE TABLE IF NOT EXISTS cursor_tracking (
    id SERIAL PRIMARY KEY,
    cursor VARCHAR(500) UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    last_used TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    events_fetched BIGINT DEFAULT 0
);
