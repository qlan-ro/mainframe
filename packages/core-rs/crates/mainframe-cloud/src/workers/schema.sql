CREATE TABLE project_workers (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  public_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  retired_at TEXT,
  UNIQUE (project_id, public_id)
);

CREATE TABLE worker_grants (
  worker_id TEXT NOT NULL REFERENCES project_workers(id) ON DELETE CASCADE,
  membership_id TEXT NOT NULL REFERENCES memberships(id),
  workspace_id TEXT NOT NULL UNIQUE,
  granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
  PRIMARY KEY (worker_id, membership_id)
);

CREATE VIEW live_worker_grants AS
  SELECT w.project_id, g.worker_id, g.membership_id, g.workspace_id
  FROM worker_grants g
  JOIN project_workers w ON w.id = g.worker_id
  JOIN memberships m ON m.id = g.membership_id AND m.project_id = w.project_id
  WHERE w.retired_at IS NULL AND g.granted = 1 AND m.ended_at IS NULL;

CREATE TABLE worker_requests (
  actor_id TEXT NOT NULL REFERENCES memberships(id),
  request_id TEXT NOT NULL,
  worker_id TEXT NOT NULL REFERENCES project_workers(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  membership_id TEXT REFERENCES memberships(id),
  granted INTEGER,
  PRIMARY KEY (actor_id, request_id)
);

ALTER TABLE shares ADD COLUMN worker_id TEXT REFERENCES project_workers(id);
CREATE INDEX shares_active_worker ON shares(worker_id) WHERE revoked_at IS NULL;

CREATE TABLE worker_share_exclusions (
  share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (share_id, user_id)
);

CREATE VIEW eligible_worker_viewers AS
  SELECT s.id AS share_id, viewer.membership_id
  FROM shares s
  JOIN live_worker_grants author ON author.worker_id = s.worker_id
    AND author.project_id = s.project_id AND author.membership_id = s.owner_id
  JOIN live_worker_grants viewer ON viewer.worker_id = s.worker_id
  JOIN memberships m ON m.id = viewer.membership_id
  WHERE s.revoked_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM worker_share_exclusions x WHERE x.share_id = s.id AND x.user_id = m.user_id
  );
