/**
 * QuickTaskForm — the quick-add body: type, title, details (paste an image to
 * attach), priority, and ⌘↵ to create. `useQuickTask` owns the draft; the
 * dialog owns the frame and the project.
 */
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Segmented } from '@/components/ui/segmented';
import { Textarea } from '@/components/ui/textarea';
import type { PendingAttachment } from './sidebar/use-task-attachments';
import { PRIORITY_NAMES, TYPE_NAMES } from './task-names';
import type { QuickPriority, QuickType, useQuickTask } from './use-quick-task';

const TYPES = (['feature', 'bug'] satisfies QuickType[]).map((id) => ({
  id,
  label: TYPE_NAMES[id],
  testId: `tasks-quick-${id}`,
}));
const PRIORITIES = (['low', 'medium', 'high'] satisfies QuickPriority[]).map((id) => ({
  id,
  label: PRIORITY_NAMES[id],
  testId: `tasks-quick-priority-${id}`,
}));

function PendingImages({ files, onRemove }: { files: PendingAttachment[]; onRemove: (id: string) => void }) {
  if (files.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <div key={f.id} className="relative group rounded-md border border-border overflow-hidden bg-background">
          <img src={`data:${f.mimeType};base64,${f.data}`} alt={f.filename} className="w-16 h-16 object-cover block" />
          <button
            type="button"
            onClick={() => onRemove(f.id)}
            className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/50 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
            aria-label={`Remove ${f.filename}`}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

function QuickTaskFooter({ draft }: { draft: ReturnType<typeof useQuickTask> }) {
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-border shrink-0">
      <span className="text-xs text-muted-foreground">
        <kbd className="rounded border bg-muted px-1 py-0.5 text-xs">⌘↵</kbd> to create ·{' '}
        <kbd className="rounded border bg-muted px-1 py-0.5 text-xs">Esc</kbd> to cancel
      </span>
      <Button
        size="sm"
        data-testid="tasks-quick-create"
        onClick={() => void draft.submit()}
        disabled={!draft.fields.title.trim() || draft.saving}
      >
        {draft.saving ? 'Creating…' : 'Create'}
      </Button>
    </div>
  );
}

export function QuickTaskForm({ draft }: { draft: ReturnType<typeof useQuickTask> }) {
  const { fields, change } = draft;
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => titleRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const createOnModEnter = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    void draft.submit();
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">
        <Segmented label="Type" options={TYPES} value={fields.type} onChange={(type) => change({ type })} />
        <Input
          ref={titleRef}
          data-testid="tasks-quick-title"
          aria-label="Title"
          type="text"
          value={fields.title}
          onChange={(e) => change({ title: e.target.value })}
          placeholder="What needs to be done?"
          className="shrink-0"
          onKeyDown={createOnModEnter}
        />
        <div className="flex flex-col gap-1">
          <Textarea
            data-testid="tasks-quick-body"
            aria-label="Details"
            value={fields.body}
            onChange={(e) => change({ body: e.target.value })}
            onPaste={(e) => void draft.attachPasted(e)}
            placeholder="Details (optional)"
            rows={2}
            className="max-h-[min(16rem,40dvh)] overflow-y-auto resize-none"
            onKeyDown={createOnModEnter}
          />
          <span className="text-xs text-muted-foreground">Paste image to attach</span>
        </div>
        <PendingImages files={draft.pending} onRemove={draft.removePending} />
        <div className="flex items-center gap-2">
          <Label className="text-muted-foreground">Priority</Label>
          <Segmented
            label="Priority"
            options={PRIORITIES}
            value={fields.priority}
            onChange={(priority) => change({ priority })}
          />
        </div>
      </div>
      <QuickTaskFooter draft={draft} />
    </>
  );
}
