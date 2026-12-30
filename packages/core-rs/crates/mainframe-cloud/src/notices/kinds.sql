-- Without the old CHECK on the kind, which knew no tasks or reviews.
CREATE TABLE notices_any (
  user_id TEXT NOT NULL REFERENCES users(id),
  seq INTEGER NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES memberships(id),
  actor_id TEXT NOT NULL REFERENCES memberships(id),
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, seq)
) WITHOUT ROWID;
INSERT INTO notices_any SELECT user_id, seq, project_id, recipient_id, actor_id, kind, item_id, created_at FROM notices;
DROP TABLE notices;
ALTER TABLE notices_any RENAME TO notices;
CREATE INDEX notices_by_age ON notices(created_at);
