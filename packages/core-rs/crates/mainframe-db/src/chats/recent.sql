WITH RECURSIVE recent(id) AS (
  SELECT c.id FROM chats c
  WHERE c.deleted_at IS NULL AND c.status <> 'archived' AND c.pinned = 0
    AND c.automation_run_id IS NULL
    AND (c.temporary = 0 OR (?2 AND c.parent_chat_id IS NULL))
    AND NOT EXISTS (SELECT 1 FROM session_moves m WHERE m.chat_id=c.id AND m.arrived_chat_id IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM delegated_tasks t JOIN chats p ON p.id=t.parent_chat_id
      WHERE t.child_chat_id=c.id AND t.role <> 'session' AND p.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM session_moves m WHERE m.chat_id=p.id AND m.arrived_chat_id IS NOT NULL)
    )
  ORDER BY c.updated_at DESC, c.rowid DESC LIMIT ?1
), wanted(id) AS (
  SELECT id FROM recent
  UNION SELECT value FROM json_each(?3)
  UNION SELECT id FROM chats WHERE pinned=1 AND status <> 'archived' AND automation_run_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM session_moves m WHERE m.chat_id=chats.id AND m.arrived_chat_id IS NOT NULL)
  UNION SELECT child_chat_id FROM delegated_tasks WHERE status IN ('queued','running','waiting') AND role <> 'session'
  UNION SELECT c.parent_chat_id FROM chats c JOIN wanted w ON c.id=w.id
    WHERE c.parent_chat_id IS NOT NULL AND c.deleted_at IS NULL
)
