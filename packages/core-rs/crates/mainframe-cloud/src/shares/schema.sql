CREATE TABLE shares (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('project', 'selected')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  end_reason TEXT CHECK (end_reason IN ('history_changed')),
  UNIQUE (owner_id, request_id)
);
CREATE UNIQUE INDEX shares_active_source ON shares(owner_id, source_id) WHERE revoked_at IS NULL;
CREATE INDEX shares_active_project ON shares(project_id, created_at, id) WHERE revoked_at IS NULL;

CREATE TABLE share_recipients (
  share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  membership_id TEXT NOT NULL REFERENCES memberships(id),
  PRIMARY KEY (share_id, membership_id)
);
