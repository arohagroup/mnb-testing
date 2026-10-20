-- Additive source-linked finance posting idempotency and review queue.
CREATE TABLE IF NOT EXISTS finance_posting_events (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  journal_id TEXT,
  status TEXT NOT NULL DEFAULT 'NeedsReview'
    CHECK (status IN ('Posted', 'NeedsReview')),
  reason TEXT,
  source_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT finance_posting_events_source_event_unique
    UNIQUE (source_type, source_id, event_type)
);
CREATE INDEX IF NOT EXISTS finance_posting_events_status_idx
  ON finance_posting_events(status, updated_at DESC);