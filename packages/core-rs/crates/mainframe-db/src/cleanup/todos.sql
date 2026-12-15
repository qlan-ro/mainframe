WITH dependencies AS (
  SELECT project_id,
    CASE WHEN json_valid(dependencies) THEN
      CASE WHEN json_type(dependencies)='array' THEN dependencies END
    END AS refs
  FROM todos
), protected AS (
  SELECT project_id, ref.value AS number, ref.type AS kind
  FROM dependencies, json_each(refs) AS ref
)
SELECT id, updated_at FROM todos t
WHERE status='done' AND julianday(updated_at)<julianday('now',printf('-%d days',?1))
  AND CASE WHEN json_valid(dependencies) THEN json_array_length(dependencies)=0 ELSE 0 END
  AND NOT EXISTS (SELECT 1 FROM dependencies d WHERE d.project_id=t.project_id AND refs IS NULL)
  AND NOT EXISTS (SELECT 1 FROM protected p WHERE p.project_id=t.project_id
    AND (kind!='integer' OR number=t.number))
  AND NOT EXISTS (SELECT 1 FROM github_pairs WHERE todo_id=t.id)
ORDER BY id
