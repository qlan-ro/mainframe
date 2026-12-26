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
export function useIssueEdit({ api, issue, onUpdated, onChanged }: Options) {
  const [base, setBase] = useState(issue);
  const [fields, setFields] = useState(() => fieldsOf(issue));
  const [note, setNote] = useState('');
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

  async function save(revision = base.revision, next = fields) {
    const title = next.title.trim();
    if (!title || saving) return;
    const draft = { ...next, title };
    setFields(draft);
    setSaving(true);
    setError('');
    setNote('');
    try {
      const updated = await saveFields(api, base, draft, revision, (latest, changes) => {
        if (!mountedRef.current) return;
        setNote('A teammate changed ' + changes.join(', ') + '.');
        onUpdated(latest);
        onChanged();
      });
      if (!mountedRef.current) return;
      if ('conflict' in updated) setConflict(updated.conflict);
      else {
        apply(updated);
        onChanged();
      }
    } catch (err) {
      if (mountedRef.current) setError(formatCloudError(err, 'Couldn’t save changes. Try again.'));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  return {
    fields,
    base,
    note,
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

async function saveFields(
  api: CloudApi,
  base: CloudIssue,
  draft: IssueFields,
  revision: number,
  notify: (latest: CloudIssue, changes: string[]) => void,
) {
  const before = fieldsOf(base);
  const keys = Object.keys(before) as (keyof IssueFields)[];
  const edited = keys.filter((k) => before[k] !== draft[k]);
  const patch = Object.fromEntries(
    edited.map((k) => [k, draft[k] === UNASSIGNED && k === 'assigneeId' ? null : draft[k]]),
  );
  const send = (version: number) => api.updateIssue(base.projectId, base.id, { ...patch, revision: version });
  try {
    return await send(revision);
  } catch (error) {
    if (!isRevisionConflict(error)) throw error;
    const latest = await api.issue(base.projectId, base.id);
    const theirs = fieldsOf(latest);
    const changed = keys.filter((k) => theirs[k] !== before[k]);
    if (changed.some((k) => edited.includes(k) && draft[k] !== theirs[k])) return { conflict: latest };
    if (changed.length)
      notify(
        latest,
        changed.map((k) => (k === 'assigneeId' ? 'assignee' : k)),
      );
    return edited.every((k) => draft[k] === theirs[k]) ? latest : send(latest.revision);
  }
}
