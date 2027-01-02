SELECT c.id, c.automation_run_id, c.status, c.updated_at, task.id IS NOT NULL,
  COALESCE(
    c.pinned=0 AND c.temporary=0
    AND (c.status='archived' OR c.queue_pause_reason IS NULL)
    AND COALESCE(c.process_state,'idle')='idle'
    AND julianday(c.updated_at) < julianday('now',printf('-%d days',?1))
    AND (c.status <> 'archived' OR julianday(c.archived_at) < julianday('now',printf('-%d days',?1)))
    AND (c.status IN ('ended','archived')
         OR (c.status='active' AND (task.id IS NOT NULL OR c.automation_run_id IS NOT NULL)))
    AND NOT EXISTS (SELECT 1 FROM turn_bookmarks WHERE chat_id=c.id)
    AND NOT EXISTS (SELECT 1 FROM idle_compaction_queue WHERE chat_id=c.id)
    AND NOT EXISTS (SELECT 1 FROM idle_compaction_runs WHERE chat_id=c.id AND outcome='running')
    AND NOT EXISTS (SELECT 1 FROM chat_handoffs WHERE chat_id=c.id AND status='pending')
    AND NOT EXISTS (SELECT 1 FROM outgoing_handoffs WHERE chat_id=c.id AND offer_id IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM chats child WHERE child.parent_chat_id=c.id AND child.deleted_at IS NULL
      AND (c.automation_run_id IS NULL OR child.automation_run_id IS NOT c.automation_run_id)
    )
    AND NOT EXISTS (
      SELECT 1 FROM delegated_tasks t WHERE (t.parent_chat_id=c.id OR t.child_chat_id=c.id)
        AND (t.status NOT IN ('completed','failed','cancelled','interrupted')
          OR t.delivery NOT IN ('delivered','acknowledged','dropped')
          OR julianday(t.updated_at) IS NULL
          OR julianday(t.updated_at) >= julianday('now',printf('-%d days',?1)))
    ),0
  ) AS eligible,
  c.parent_chat_id
FROM chats c LEFT JOIN delegated_tasks task ON task.child_chat_id=c.id AND task.role <> 'session'
WHERE c.deleted_at IS NULL AND (c.automation_run_id IS NOT NULL)=?2
ORDER BY c.id
