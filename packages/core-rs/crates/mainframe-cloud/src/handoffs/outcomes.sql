CREATE TABLE handoff_outcomes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  owner_user TEXT NOT NULL,
  recipient_user TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'withdrawn')),
  created_at TEXT NOT NULL,
  decided_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  completed_key TEXT
);
