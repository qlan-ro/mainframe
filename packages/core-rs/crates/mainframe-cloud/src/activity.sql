-- Counts what the apps read per project, so that an unchanged one is not asked about. Issues have their own count.
-- Every change to a grant, recipient or bot audience also writes the worker, share or bot it belongs to.
ALTER TABLE projects ADD COLUMN activity INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER memberships_activity_insert AFTER INSERT ON memberships BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER memberships_activity_update AFTER UPDATE ON memberships BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER shares_activity_insert AFTER INSERT ON shares BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER shares_activity_update AFTER UPDATE ON shares BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER shared_bots_activity_insert AFTER INSERT ON shared_bots BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER shared_bots_activity_update AFTER UPDATE ON shared_bots BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER project_workers_activity_insert AFTER INSERT ON project_workers BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER project_workers_activity_update AFTER UPDATE ON project_workers BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER artifacts_activity_insert AFTER INSERT ON artifacts BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER artifacts_activity_update AFTER UPDATE ON artifacts BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER handoff_offers_activity_insert AFTER INSERT ON handoff_offers BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER handoff_offers_activity_update AFTER UPDATE ON handoff_offers BEGIN
  UPDATE projects SET activity = activity + 1 WHERE id = NEW.project_id;
END;
CREATE TRIGGER artifact_reviews_activity_insert AFTER INSERT ON artifact_reviews BEGIN
  UPDATE projects SET activity = activity + 1
    WHERE id = (SELECT project_id FROM artifacts WHERE id = NEW.artifact_id);
END;
CREATE TRIGGER artifact_reviews_activity_update AFTER UPDATE ON artifact_reviews BEGIN
  UPDATE projects SET activity = activity + 1
    WHERE id = (SELECT project_id FROM artifacts WHERE id = NEW.artifact_id);
END;
CREATE TRIGGER users_activity_name AFTER UPDATE OF name ON users BEGIN
  UPDATE projects SET activity = activity + 1
    WHERE id IN (SELECT project_id FROM memberships WHERE user_id = NEW.id AND ended_at IS NULL);
END;
