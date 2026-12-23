-- Counts one person's notices only, so a number says nothing about other people's.
ALTER TABLE users ADD COLUMN notices_seq INTEGER NOT NULL DEFAULT 0;

CREATE TABLE notices (
  user_id TEXT NOT NULL REFERENCES users(id),
  seq INTEGER NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES memberships(id),
  actor_id TEXT NOT NULL REFERENCES memberships(id),
  kind TEXT NOT NULL CHECK (kind IN ('session', 'artifact', 'chat')),
  item_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, seq)
) WITHOUT ROWID;
CREATE INDEX notices_by_age ON notices(created_at);

CREATE VIEW share_viewers AS
  SELECT s.id AS share_id, viewer.id AS membership_id
  FROM shares s
  JOIN memberships author ON author.id = s.owner_id AND author.ended_at IS NULL
  JOIN memberships viewer ON viewer.project_id = s.project_id AND viewer.ended_at IS NULL
  WHERE s.revoked_at IS NULL AND viewer.id != s.owner_id
    AND (s.worker_id IS NULL OR EXISTS (
      SELECT 1 FROM eligible_worker_viewers e WHERE e.share_id = s.id AND e.membership_id = viewer.id))
    AND (s.audience = 'project' OR EXISTS (
      SELECT 1 FROM share_recipients r WHERE r.share_id = s.id AND r.membership_id = viewer.id));

ALTER TABLE projects ADD COLUMN issues_revision INTEGER NOT NULL DEFAULT 0;
CREATE TRIGGER issue_added AFTER INSERT ON issues BEGIN
  UPDATE projects SET issues_revision = issues_revision + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER issue_changed AFTER UPDATE ON issues BEGIN
  UPDATE projects SET issues_revision = issues_revision + 1 WHERE id = NEW.project_id;
END;
