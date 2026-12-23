CREATE TABLE device_keys (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,
    PRIMARY KEY (user_id, public_key)
);
ALTER TABLE branch_sources ADD COLUMN public_key TEXT;
ALTER TABLE handoff_offers ADD COLUMN public_key TEXT;
ALTER TABLE invitations ADD COLUMN public_key TEXT;
UPDATE invitations SET status='revoked' WHERE status='pending';
