ALTER TABLE invitations ADD COLUMN proof TEXT;
ALTER TABLE invitations ADD COLUMN invitee_key TEXT;
ALTER TABLE invitations ADD COLUMN invitee_proof TEXT;
UPDATE invitations SET status='revoked' WHERE status='pending';
