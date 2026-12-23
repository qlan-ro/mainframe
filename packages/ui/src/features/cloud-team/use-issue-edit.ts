import { useEffect, useRef, useState } from 'react';
import type { CloudApi, CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { formatCloudError, isRevisionConflict, UNASSIGNED } from './cloud-errors';

interface Options {
  api: CloudApi;
  project: CloudProject;
  issue: CloudIssue;
  onUpdated: (issue: CloudIssue) => void;
  onChanged: () => void;
}

const fieldsOf = ({ title, description, status, assigneeId }: CloudIssue) => ({
  title,
  description,
  status,
  assigneeId: assigneeId ?? UNASSIGNED,
});
export type IssueFields = ReturnType<typeof fieldsOf>;

/** One person's edit of a shared task, checked against the revision it began from. */
export function useIssueEdit({ api, project, issue, onUpdated, onChanged }: Options) {
  const [base, setBase] = useState(issue);
  const [fields, setFields] = useState(() => fieldsOf(issue));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<CloudIssue | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function apply(next: CloudIssue) {
    setBase(next);
    setFields(fieldsOf(next));
    setConflict(null);
    setError('');
    onUpdated(next);
  }

  async function showConflict(err: unknown) {
    try {
      const latest = await api.issue(project.id, issue.id);
      if (!mountedRef.current) return;
      setConflict(latest);
      onUpdated(latest);
      onChanged();
    } catch {
      if (mountedRef.current) setError(formatCloudError(err, 'This task changed. Reload it and try again.'));
    }
  }

  async function save(revision = base.revision) {
    const title = fields.title.trim();
    if (!title || saving) return;
    setSaving(true);
    setError('');
    const assigneeId = fields.assigneeId === UNASSIGNED ? null : fields.assigneeId;
    try {
      const updated = await api.updateIssue(project.id, issue.id, { ...fields, title, assigneeId, revision });
      if (!mountedRef.current) return;
      apply(updated);
      onChanged();
    } catch (err) {
      if (!mountedRef.current) return;
      if (isRevisionConflict(err)) await showConflict(err);
      else setError(formatCloudError(err, 'Couldn’t save changes. Try again.'));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  return {
    fields,
    change: (part: Partial<IssueFields>) => setFields((now) => ({ ...now, ...part })),
    changed: JSON.stringify(fields) !== JSON.stringify(fieldsOf(base)),
    revision: base.revision,
    saving,
    error,
    conflict,
    apply,
    save,
  };
}
