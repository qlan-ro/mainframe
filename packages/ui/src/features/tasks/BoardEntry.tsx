import { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { hasBinding, projectAccess, refreshCloud } from '../cloud/workspace';
import { TaskProjectBadge } from './TaskProjectBadge';
import { useTodosStore } from './use-todos-store';
import type { ProjectOption } from './ProjectFilter';

interface Props {
  port: number;
  projects: ProjectOption[];
}

/** Adds tasks from the board. A quiet row until it is used, then a field that stays for the next one. */
export function BoardEntry({ port, projects }: Props) {
  const [open, setOpen] = useState(false);
  if (open) return <EntryField port={port} projects={projects} close={() => setOpen(false)} />;
  return (
    <button
      type="button"
      data-testid="tasks-new-row"
      className="flex h-8 shrink-0 items-center gap-2 rounded-md px-[11px] text-sm text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:focus-line-inset"
      onClick={() => setOpen(true)}
    >
      <Plus aria-hidden className="size-4" />
      New task
    </button>
  );
}

function useEntry({ port, projects }: Props) {
  const [picked, pick] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef('');
  const target = projects.find((p) => p.value === picked) ?? projects[0];
  const create = useTodosStore((s) => s.create);
  if (!target) return null;
  const { value: id } = target;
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
  function change(next: string) {
    setTitle(next);
    request.current = '';
    setError('');
  }
  function choose(next: string) {
    pick(next);
    request.current = '';
  }
  return { target, choose, title, change, busy, error, submit };
}

function EntryField({ close, ...props }: Props & { close: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const entry = useEntry(props);
  if (!entry) return null;
  const { target, title, busy, error } = entry;
  return (
    <div
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!title.trim() && !choosing && !currentTarget.contains(relatedTarget)) close();
      }}
    >
      <div className="flex h-8 items-center gap-2 rounded-md border border-input bg-card pr-1 pl-2.5 focus-within:focus-line-inset">
        <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input
          ref={input}
          autoFocus
          data-noring
          data-testid="tasks-new-title"
          aria-label="New task"
          aria-invalid={!!error}
          placeholder="New task"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          readOnly={busy}
          value={title}
          onChange={(e) => entry.change(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') void entry.submit();
            if (e.key === 'Escape') close();
          }}
        />
        <Select value={target.value} disabled={busy} onOpenChange={setChoosing} onValueChange={entry.choose}>
          <SelectTrigger
            aria-label={'New task in ' + target.label}
            data-testid="tasks-new-project"
            className="h-6! shrink-0 border-transparent px-1 shadow-none"
          >
            <TaskProjectBadge project={{ id: target.value, name: target.label }} testId="tasks-new-avatar" />
          </SelectTrigger>
          <SelectContent
            align="end"
            className="w-max max-w-72 min-w-40"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              input.current?.focus();
            }}
          >
            {props.projects.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {error && <FieldMessage error={error} />}
    </div>
  );
}
