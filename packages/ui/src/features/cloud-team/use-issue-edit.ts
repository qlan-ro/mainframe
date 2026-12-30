import { useEffect, useRef, useState } from 'react';
import { useKeptState } from '../shared/kept-forms';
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
  const [base, setBase] = useKeptState('base', () => issue);
  const [fields, setFields] = useKeptState('fields', () => fieldsOf(issue));
  const [notes, setNotes] = useState<(keyof IssueFields)[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pickError, setPickError] = useState('');
  const [conflict, setConflict] = useState<{ latest: CloudIssue; keys: (keyof IssueFields)[] } | null>(null);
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
    setPickError('');
    onUpdated(next);
  }

  function pick(change: Partial<IssueFields>, name: string) {
    void save({ ...fields, ...change }, base, () => {
      setFields(fields);
      setPickError(`Couldn’t set it to ${name}. Try again.`);
    });
  }

  async function save(next = fields, original = base, onFail?: () => void): Promise<boolean> {
    const title = next.title.trim();
    if (!title || saving) return false;
    const draft = { ...next, title };
    setFields(draft);
    setSaving(true);
    setError('');
    setPickError('');
    setNotes([]);
    try {
      const updated = await saveFields(api, original, draft, (latest, changes) => {
        if (!mountedRef.current) return;
        setNotes(changes);
        onUpdated(latest);
        onChanged();
      });
      if (!mountedRef.current) return true;
      if ('conflict' in updated) setConflict(updated.conflict);
      else {
        apply(updated);
        onChanged();
      }
      return true;
    } catch (err) {
      if (!mountedRef.current) return false;
      if (onFail) onFail();
      else setError(formatCloudError(err, 'Couldn’t save changes. Try again.'));
      return false;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  function resolve(mine: boolean) {
    if (!conflict || saving) return;
    const {
      latest,
      keys: [key, ...rest],
    } = conflict;
    if (!key) return;
    const theirs = fieldsOf(latest);
    const draft = mine ? fields : { ...fields, [key]: theirs[key] };
    if (rest.length) {
      setFields(draft);
      setConflict({ latest, keys: rest });
      return;
    }
    const before = fieldsOf(base);
    const patch = Object.entries(draft).filter(([field, value]) => before[field as keyof IssueFields] !== value);
    const merged = { ...theirs, ...Object.fromEntries(patch) };
    apply(latest);
    if (JSON.stringify(merged) !== JSON.stringify(theirs)) void save(merged, latest);
    else onChanged();
  }

  return {
    fields,
    base,
    notes,
    resolve,
    change: (part: Partial<IssueFields>) => setFields((now) => ({ ...now, ...part })),
    changed: JSON.stringify(fields) !== JSON.stringify(fieldsOf(base)),
    revision: base.revision,
    saving,
    error,
    pickError,
    pick,
    conflict,
    apply,
    save,
  };
}

async function saveFields(
  api: CloudApi,
  base: CloudIssue,
  draft: IssueFields,
  notify: (latest: CloudIssue, changes: (keyof IssueFields)[]) => void,
) {
  const before = fieldsOf(base);
  const keys = Object.keys(before) as (keyof IssueFields)[];
  const edited = keys.filter((k) => before[k] !== draft[k]);
  const patch = Object.fromEntries(
    edited.map((k) => [k, draft[k] === UNASSIGNED && k === 'assigneeId' ? null : draft[k]]),
  );
  const send = (version: number) => api.updateIssue(base.projectId, base.id, { ...patch, revision: version });
  try {
    return await send(base.revision);
  } catch (error) {
    if (!isRevisionConflict(error)) throw error;
    const latest = await api.issue(base.projectId, base.id);
    const theirs = fieldsOf(latest);
    const changed = keys.filter((k) => theirs[k] !== before[k]);
    const overlap = changed.filter((k) => edited.includes(k) && draft[k] !== theirs[k]);
    if (overlap.length) return { conflict: { latest, keys: overlap } };
    if (changed.length)
      notify(
        latest,
        changed.filter((k) => !edited.includes(k)),
      );
    return edited.every((k) => draft[k] === theirs[k]) ? latest : send(latest.revision);
  }
}
