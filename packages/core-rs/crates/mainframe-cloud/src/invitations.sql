ALTER TABLE users DROP COLUMN email;
DROP TABLE invitations;
CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  link_hash BLOB UNIQUE NOT NULL,
  invited_by TEXT NOT NULL REFERENCES memberships(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  membership_id TEXT REFERENCES memberships(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX invitations_by_project ON invitations(project_id, status);
CREATE TABLE invitation_attempts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  started INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
