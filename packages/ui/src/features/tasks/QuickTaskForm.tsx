import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { PendingAttachment } from './sidebar/use-task-attachments';
import { STATUS_NAMES } from './task-names';
import type { useQuickTask } from './use-quick-task';
import { useState } from 'react';

function PendingImages({ files, onRemove }: { files: PendingAttachment[]; onRemove: (id: string) => void }) {
  if (files.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <div key={f.id} className="relative group rounded-md border border-border overflow-hidden bg-background">
          <img src={`data:${f.mimeType};base64,${f.data}`} alt={f.filename} className="w-16 h-16 object-cover block" />
          <button
            type="button"
            data-testid={'tasks-quick-remove-' + f.id}
            onClick={() => onRemove(f.id)}
            className="absolute top-0.5 right-0.5 p-0.5 rounded bg-background text-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
            aria-label={`Remove ${f.filename}`}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

type Draft = ReturnType<typeof useQuickTask>;

function QuickTaskFooter({ draft: d }: { draft: Draft }) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-3 border-t">
      <Button
        variant="ghost"
        data-testid="tasks-quick-clear"
        disabled={d.saving || !!d.reading}
        disabledReason={d.changed ? undefined : 'There is nothing to clear'}
        onClick={d.clear}
      >
        Clear
      </Button>
      <Button
        busy={d.saving}
        data-testid="tasks-quick-create"
        disabled={d.blocked}
        disabledReason={
          !d.titles.length ? 'Give the task a title first' : d.reading ? 'Wait until the image is read' : undefined
        }
        onClick={() => void d.submit()}
      >
        {d.created ? 'Retry' : d.batch ? `Create ${d.titles.length} tasks ⌘↵` : 'Create'}
      </Button>
    </div>
  );
}

export function QuickTaskForm({ draft: d }: { draft: Draft }) {
  const [index, setIndex] = useState(-1);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => titleRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const locked = d.saving || !!d.created;
  function key(e: React.KeyboardEvent, title = false) {
    if (e.nativeEvent.isComposing) return;
    if (title && d.matches.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      setIndex(Math.max(-1, Math.min(d.matches.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))));
    }
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey || (title && !d.batch))) return;
    e.preventDefault();
    const match = d.matches[index];
    if (title && match && !e.metaKey && !e.ctrlKey) d.show(match.id);
    else void d.submit();
  }
  return (
    <>
      <fieldset disabled={d.saving} className="flex min-h-0 flex-col gap-3 overflow-auto px-4 py-3">
        <Textarea
          disabled={locked}
          ref={titleRef}
          className="min-h-9 max-h-48 resize-none overflow-auto"
          rows={1}
          aria-label="Title"
          data-testid="tasks-quick-title"
          placeholder="What needs to be done?"
          value={d.fields.title}
          onChange={(e) => {
            setIndex(-1);
            d.change({ title: e.target.value });
          }}
          onKeyDown={(e) => key(e, true)}
          onPaste={(e) => void d.attachPasted(e)}
        />
        {d.matches.map((task, i) => (
          <button
            type="button"
            className="flex min-w-0 text-left text-sm hover:bg-muted aria-current:bg-muted"
            aria-current={index === i}
            data-testid={'tasks-quick-match-' + task.id}
            key={task.id}
            onClick={() => d.show(task.id)}
          >
            <FadeLabel>
              {task.title} · {STATUS_NAMES[task.status]}
            </FadeLabel>
          </button>
        ))}
        {d.batch ? (
          <button
            type="button"
            data-testid="tasks-quick-one"
            className="text-sm text-accent-ink"
            onClick={() => d.change({ title: d.titles[0]!, body: [...d.titles.slice(1), d.fields.body].join('\n') })}
          >
            Make it one task
          </button>
        ) : (
          <Textarea
            data-testid="tasks-quick-body"
            disabled={locked}
            aria-label="Details"
            value={d.fields.body}
            onChange={(e) => d.change({ body: e.target.value })}
            onPaste={(e) => void d.attachPasted(e)}
            placeholder="Details (optional)"
            rows={2}
            className="max-h-[min(16rem,40dvh)] overflow-auto"
            onKeyDown={(e) => key(e)}
          />
        )}
        {d.blocked && <span role="alert">Make it one task to keep details and images together.</span>}
        <PendingImages files={d.pending} onRemove={d.removePending} />
      </fieldset>
      <QuickTaskFooter draft={d} />
    </>
  );
}
