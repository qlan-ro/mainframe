CREATE TABLE bot_templates (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  instructions TEXT NOT NULL,
  skills TEXT NOT NULL,
  adapter_id TEXT,
  model TEXT,
  delegation TEXT NOT NULL CHECK (delegation IN ('ask', 'manual')),
  revision INTEGER NOT NULL,
  author_id TEXT NOT NULL REFERENCES memberships(id),
  updated_by TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, author_id, request_id)
);
CREATE INDEX bot_templates_by_project ON bot_templates(project_id, name);
