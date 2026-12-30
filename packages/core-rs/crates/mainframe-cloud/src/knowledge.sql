CREATE TABLE knowledge_revisions (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  instructions TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES memberships(id),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, revision)
);

CREATE TABLE knowledge_entries (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES memberships(id),
  text TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (project_id, author_id, request_id)
);
CREATE INDEX knowledge_entries_by_project ON knowledge_entries(project_id, deleted_at);
