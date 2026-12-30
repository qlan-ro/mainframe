CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_hash BLOB UNIQUE NOT NULL,
  access_until INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_by_user ON sessions(user_id);
CREATE INDEX sessions_by_expiry ON sessions(expires);

CREATE TABLE refresh_tokens (
  digest BLOB PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX refresh_by_session ON refresh_tokens(session_id);
