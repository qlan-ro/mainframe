-- Triggers keep both totals, so no writer can forget one. A row counts 512 bytes besides its text.
ALTER TABLE projects ADD COLUMN artifact_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN record_bytes INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER version_stored AFTER INSERT ON artifact_versions BEGIN
  UPDATE projects SET artifact_bytes = artifact_bytes + 512 + octet_length(NEW.bundle) + octet_length(NEW.note)
  WHERE id = (SELECT project_id FROM artifacts WHERE id = NEW.artifact_id);
END;
CREATE TRIGGER version_deleted AFTER DELETE ON artifact_versions BEGIN
  UPDATE projects SET artifact_bytes = artifact_bytes - 512 - octet_length(OLD.bundle) - octet_length(OLD.note)
  WHERE id = (SELECT project_id FROM artifacts WHERE id = OLD.artifact_id);
END;
-- The cascade runs once the artifact is gone, too late to tell which project shrinks.
CREATE TRIGGER artifact_deleted BEFORE DELETE ON artifacts BEGIN
  DELETE FROM artifact_versions WHERE artifact_id = OLD.id;
END;

-- 100 MiB. These rows only go away with their project, which takes the total along.
CREATE TRIGGER records_limited AFTER UPDATE OF record_bytes ON projects
WHEN NEW.record_bytes > OLD.record_bytes AND NEW.record_bytes > 104857600 BEGIN
  SELECT RAISE(ABORT, 'project_records_full');
END;

CREATE TRIGGER issue_recorded AFTER INSERT ON issues BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.title) + octet_length(NEW.description)
  WHERE id = NEW.project_id;
END;
CREATE TRIGGER issue_rewritten AFTER UPDATE OF title, description ON issues BEGIN
  UPDATE projects SET record_bytes = record_bytes + octet_length(NEW.title) + octet_length(NEW.description)
    - octet_length(OLD.title) - octet_length(OLD.description)
  WHERE id = NEW.project_id;
END;
CREATE TRIGGER comment_recorded AFTER INSERT ON comments BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.body)
  WHERE id = (SELECT project_id FROM issues WHERE id = NEW.issue_id);
END;

CREATE TRIGGER artifact_comment_recorded AFTER INSERT ON artifact_comments BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.body)
  WHERE id = (SELECT project_id FROM artifacts WHERE id = NEW.artifact_id);
END;
CREATE TRIGGER artifact_review_recorded AFTER INSERT ON artifact_reviews BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.note)
  WHERE id = (SELECT project_id FROM artifacts WHERE id = NEW.artifact_id);
END;
CREATE TRIGGER artifact_link_recorded AFTER INSERT ON artifact_issue_links BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512
  WHERE id = (SELECT project_id FROM artifacts WHERE id = NEW.artifact_id);
END;
CREATE TRIGGER artifact_folder_recorded AFTER INSERT ON artifact_folders BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.name) WHERE id = NEW.project_id;
END;

CREATE TRIGGER instructions_recorded AFTER INSERT ON knowledge_revisions BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.instructions) WHERE id = NEW.project_id;
END;
CREATE TRIGGER knowledge_recorded AFTER INSERT ON knowledge_entries BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.text) WHERE id = NEW.project_id;
END;

CREATE TRIGGER template_recorded AFTER INSERT ON bot_templates BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.instructions) + octet_length(NEW.skills)
  WHERE id = NEW.project_id;
END;
CREATE TRIGGER template_rewritten AFTER UPDATE OF instructions, skills ON bot_templates BEGIN
  UPDATE projects SET record_bytes = record_bytes + octet_length(NEW.instructions) + octet_length(NEW.skills)
    - octet_length(OLD.instructions) - octet_length(OLD.skills)
  WHERE id = NEW.project_id;
END;
CREATE TRIGGER bot_recorded AFTER INSERT ON shared_bots BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.instructions) + octet_length(NEW.skills)
  WHERE id = NEW.project_id;
END;
CREATE TRIGGER bot_rewritten AFTER UPDATE OF instructions ON shared_bots BEGIN
  UPDATE projects SET record_bytes = record_bytes + octet_length(NEW.instructions) - octet_length(OLD.instructions)
  WHERE id = NEW.project_id;
END;

CREATE TRIGGER share_recorded AFTER INSERT ON shares BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 WHERE id = NEW.project_id;
END;
CREATE TRIGGER handoff_recorded AFTER INSERT ON handoff_offers BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.title) WHERE id = NEW.project_id;
END;
CREATE TRIGGER invitation_recorded AFTER INSERT ON invitations BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 WHERE id = NEW.project_id;
END;
CREATE TRIGGER worker_recorded AFTER INSERT ON project_workers BEGIN
  UPDATE projects SET record_bytes = record_bytes + 512 + octet_length(NEW.name) WHERE id = NEW.project_id;
END;
