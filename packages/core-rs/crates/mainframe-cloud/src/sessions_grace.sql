ALTER TABLE refresh_tokens ADD COLUMN used_at INTEGER;
ALTER TABLE refresh_tokens ADD COLUMN successor BLOB;
ALTER TABLE sessions ADD COLUMN access_used INTEGER NOT NULL DEFAULT 0;
