CREATE TABLE artifact_folders (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE (project_id, name)
);

CREATE TABLE artifacts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES artifact_folders(id),
  title TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  latest_version INTEGER NOT NULL
);
CREATE INDEX artifacts_by_project ON artifacts(project_id, archived);

CREATE TABLE artifact_versions (
  artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  author_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  note TEXT NOT NULL,
  overwrite INTEGER NOT NULL,
  initial_folder_id TEXT REFERENCES artifact_folders(id),
  bundle TEXT NOT NULL,
  PRIMARY KEY (artifact_id, version),
  UNIQUE (author_id, request_id)
);

CREATE TABLE artifact_issue_links (
  artifact_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  PRIMARY KEY (artifact_id, version, issue_id),
  FOREIGN KEY (artifact_id, version) REFERENCES artifact_versions ON DELETE CASCADE
);
CREATE INDEX artifact_links_by_issue ON artifact_issue_links(issue_id);

CREATE TABLE artifact_reviews (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  author_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES memberships(id),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  UNIQUE (author_id, request_id),
  FOREIGN KEY (artifact_id, version) REFERENCES artifact_versions ON DELETE CASCADE
);
CREATE INDEX artifact_reviews_by_version ON artifact_reviews(artifact_id, version);

CREATE TABLE artifact_comments (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  author_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_by TEXT REFERENCES memberships(id),
  resolved_at TEXT,
  UNIQUE (author_id, request_id),
  FOREIGN KEY (artifact_id, version) REFERENCES artifact_versions ON DELETE CASCADE
);
CREATE INDEX artifact_comments_by_version ON artifact_comments(artifact_id, version);
