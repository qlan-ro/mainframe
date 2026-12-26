import { useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { hasBinding, projectAccess, refreshCloud } from '../cloud/workspace';
import { TaskProjectBadge } from './TaskProjectBadge';
import { useTodosStore } from './use-todos-store';
import type { FilterOption } from './FilterMenu';

export function BoardEntry({ port, projects }: { port: number; projects: FilterOption[] }) {
  const [picked, pick] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef('');
  const target = projects.find((p) => p.value === picked) ?? projects[0];
  const create = useTodosStore((s) => s.create);
  if (!target) return null;
  const { value: id, label: name } = target;
  async function submit() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const shared = projectAccess(id);
      request.current ||= crypto.randomUUID();
      if (shared) {
        await shared.account.api.createIssue(shared.project.id, { title: title.trim(), requestId: request.current });
        void refreshCloud();
      } else if (hasBinding(null, id)) {
        setError('Reconnect to this project to add a team task.');
        return;
      } else
        await create(
          port,
          { requestId: request.current, projectId: id, title: title.trim(), priority: 'medium', type: 'feature' },
          id,
        );
      setTitle('');
      request.current = '';
    } catch {
      setError('Couldn’t add the task. Press Enter to retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex items-start gap-1">
      <Select
        value={id}
        disabled={busy}
        onValueChange={(v) => {
          pick(v);
          request.current = '';
        }}
      >
        <SelectTrigger aria-label={'New task in ' + name} data-testid="tasks-new-project">
          <TaskProjectBadge project={{ id, name }} testId="tasks-new-avatar" />
        </SelectTrigger>
        <SelectContent>
          {projects.map((p) => (
            <SelectItem key={p.value} value={p.value}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        data-testid="tasks-new-title"
        aria-label="New task"
        placeholder="New task"
        readOnly={busy}
        value={title}
        error={error}
        onChange={(e) => {
          setTitle(e.target.value);
          request.current = '';
          setError('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit();
        }}
      />
    </div>
  );
}
