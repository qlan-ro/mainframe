SELECT id,finished_at FROM automation_runs r
WHERE status IN ('succeeded','failed','cancelled') AND typeof(finished_at)='integer'
  AND finished_at>0 AND finished_at<unixepoch('now',printf('-%d days',?1))*1000
  AND NOT EXISTS (SELECT 1 FROM automation_interactions WHERE run_id=r.id AND status='pending')
ORDER BY id
