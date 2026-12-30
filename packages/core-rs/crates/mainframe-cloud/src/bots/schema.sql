CREATE TABLE shared_bots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES project_workers(id) ON DELETE CASCADE,
  sandbox_id TEXT NOT NULL UNIQUE,
  template_id TEXT NOT NULL,
  template_revision INTEGER NOT NULL CHECK (template_revision > 0),
  name TEXT NOT NULL,
  instructions TEXT NOT NULL,
  skills TEXT NOT NULL,
  adapter_id TEXT,
  model TEXT,
  created_by TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (created_by, request_id)
);
CREATE INDEX shared_bots_by_worker ON shared_bots(project_id, worker_id);
