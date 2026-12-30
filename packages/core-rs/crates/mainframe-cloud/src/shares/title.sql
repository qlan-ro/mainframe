-- The title of a shared session, as the worker that runs it last sent it. It goes with the share.
ALTER TABLE shares ADD COLUMN title TEXT;

CREATE TRIGGER share_title_ended AFTER UPDATE OF revoked_at ON shares
WHEN NEW.revoked_at IS NOT NULL AND NEW.title IS NOT NULL BEGIN
  UPDATE shares SET title = NULL WHERE id = NEW.id;
END;
CREATE TRIGGER share_titles_left AFTER UPDATE OF ended_at ON memberships WHEN NEW.ended_at IS NOT NULL BEGIN
  UPDATE shares SET title = NULL WHERE owner_id = NEW.id AND title IS NOT NULL;
END;

CREATE TRIGGER share_title_recorded AFTER INSERT ON shares WHEN NEW.title IS NOT NULL BEGIN
  UPDATE projects SET record_bytes = record_bytes + octet_length(NEW.title) WHERE id = NEW.project_id;
END;
CREATE TRIGGER share_title_rewritten AFTER UPDATE OF title ON shares BEGIN
  UPDATE projects SET record_bytes = record_bytes + coalesce(octet_length(NEW.title), 0)
    - coalesce(octet_length(OLD.title), 0)
  WHERE id = NEW.project_id;
END;
