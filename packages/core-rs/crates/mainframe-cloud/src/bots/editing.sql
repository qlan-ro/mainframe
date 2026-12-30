ALTER TABLE shared_bots ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE shared_bots ADD COLUMN removed_at TEXT;
ALTER TABLE shared_bots ADD COLUMN audience TEXT NOT NULL DEFAULT 'project'
  CHECK (audience IN ('project', 'selected'));
ALTER TABLE shared_bots ADD COLUMN audience_changes INTEGER NOT NULL DEFAULT 0;

CREATE TABLE shared_bot_members (
  bot_id TEXT NOT NULL REFERENCES shared_bots(id) ON DELETE CASCADE,
  membership_id TEXT NOT NULL REFERENCES memberships(id),
  PRIMARY KEY (bot_id, membership_id)
);

CREATE VIEW shared_bot_viewers AS
  SELECT b.id AS bot_id, g.membership_id
  FROM shared_bots b
  JOIN live_worker_grants g ON g.worker_id = b.worker_id AND g.project_id = b.project_id
  JOIN memberships m ON m.id = g.membership_id
  WHERE b.audience = 'project' OR m.role = 'owner' OR EXISTS (
    SELECT 1 FROM shared_bot_members s
    WHERE s.bot_id = b.id AND s.membership_id = g.membership_id);
