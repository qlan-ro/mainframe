ALTER TABLE handoff_offers RENAME TO previous_offers;
DROP INDEX handoff_offers_open_source;
DROP INDEX handoff_offers_for_recipient;

CREATE TABLE handoff_offers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES memberships(id),
  recipient_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'completed', 'declined', 'withdrawn', 'expired')),
  created_at TEXT NOT NULL,
  decided_at TEXT,
  expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days')),
  CHECK (owner_id != recipient_id),
  UNIQUE (owner_id, request_id)
);
CREATE UNIQUE INDEX handoff_offers_open_source
  ON handoff_offers(owner_id, source_id) WHERE status IN ('pending', 'accepted');
CREATE INDEX handoff_offers_for_recipient
  ON handoff_offers(recipient_id, created_at, id) WHERE status IN ('pending', 'accepted');

INSERT INTO handoff_offers
SELECT *, strftime('%Y-%m-%dT%H:%M:%fZ',created_at,'+7 days') FROM previous_offers;
DROP TABLE previous_offers;
CREATE INDEX handoff_expiry ON handoff_offers(project_id,expires_at) WHERE status='pending';
