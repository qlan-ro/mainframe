CREATE TABLE handoff_offers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES memberships(id),
  recipient_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'completed', 'declined', 'withdrawn')),
  created_at TEXT NOT NULL,
  decided_at TEXT,
  CHECK (owner_id != recipient_id),
  UNIQUE (owner_id, request_id)
);
CREATE UNIQUE INDEX handoff_offers_open_source
  ON handoff_offers(owner_id, source_id) WHERE status IN ('pending', 'accepted');
CREATE INDEX handoff_offers_for_recipient
  ON handoff_offers(recipient_id, created_at, id) WHERE status IN ('pending', 'accepted');
