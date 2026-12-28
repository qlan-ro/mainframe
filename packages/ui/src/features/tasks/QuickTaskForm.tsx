import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { PendingAttachment } from './sidebar/use-task-attachments';
import { FieldMessage } from '@/components/ui/field-feedback';
import { KeyHints } from '../shared/KeyHints';
import { isMacPlatform } from '../shortcuts/platform';
import { plainText } from './quick-lines';
import { QuickTaskLines } from './QuickTaskLines';
import { STATUS_NAMES } from './task-names';
import type { useQuickTask } from './use-quick-task';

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

function footerHints({ batch, changed }: Draft) {
  const command = isMacPlatform() ? '⌘↵' : 'Ctrl+↵';
  if (batch)
    return [
      ['↵', 'next task'],
      [command, 'to create'],
    ] as const;
  return [['↵', 'to create'], ...(changed ? ([['Esc', 'keeps it for later']] as const) : [])] as const;
}

function QuickTaskFooter({ draft: d }: { draft: Draft }) {
  return (
    <div className="flex items-center gap-2 border-t px-4 py-3">
      <KeyHints className="mr-auto" hints={footerHints(d)} />
      {d.changed && (
        <Button variant="ghost" data-testid="tasks-quick-clear" disabled={d.saving || !!d.reading} onClick={d.clear}>
          Clear
        </Button>
      )}
      <Button
        busy={d.saving}
        data-testid="tasks-quick-create"
        disabled={d.blocked}
        disabledReason={
          !d.titles.length ? 'Give the task a title first' : d.reading ? 'Wait until the image is read' : undefined
        }
        onClick={() => void d.submit()}
      >
        {d.created ? 'Retry' : d.titles.length > 1 ? `Create ${d.titles.length} tasks` : 'Create'}
      </Button>
    </div>
  );
}

function Matches({ draft: d, index }: { draft: Draft; index: number }) {
  if (!d.matches.length) return null;
  return (
    <section aria-label="Tasks like this one" className="-mt-1">
      <h3 className="px-2.5 pb-1 text-meta text-muted-foreground">Tasks like this one</h3>
      {d.matches.map((task, i) => (
        <button
          type="button"
          className="flex h-7 w-full min-w-0 items-center gap-2.5 rounded-md px-2.5 text-left text-sm outline-none hover:bg-muted focus-visible:focus-line-inset aria-current:bg-muted"
          aria-current={index === i}
          data-testid={'tasks-quick-match-' + task.id}
          key={task.id}
          onClick={() => d.show(task.id)}
        >
          <span className="shrink-0 text-muted-foreground tabular-nums">#{task.number}</span>
          <FadeLabel className="flex-1">{task.title}</FadeLabel>
          <span className="shrink-0 text-meta text-muted-foreground">{STATUS_NAMES[task.status]}</span>
        </button>
      ))}
    </section>
  );
}

function OneTask({ draft: d }: { draft: Draft }) {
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
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey || title)) return;
    e.preventDefault();
    const match = d.matches[index];
    if (title && match && !e.metaKey && !e.ctrlKey) d.show(match.id);
    else void d.submit();
  }
  return (
    <>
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
          d.change({ title: plainText(e.target.value) });
        }}
        onKeyDown={(e) => key(e, true)}
        onPaste={(e) => void d.attachPasted(e)}
      />
      <Matches draft={d} index={index} />
      <div className="grid gap-1">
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
        <span className="text-meta text-muted-foreground">Paste image to attach</span>
      </div>
    </>
  );
}

export function QuickTaskForm({ draft: d }: { draft: Draft }) {
  return (
    <>
      <fieldset disabled={d.saving} className="flex min-h-0 flex-col gap-3 overflow-auto px-4 py-3">
        {d.batch ? (
          <QuickTaskLines
            lines={d.fields.title.split('\n')}
            disabled={d.saving}
            change={(lines) => d.change({ title: lines.join('\n') })}
            submit={() => void d.submit()}
            makeOne={() =>
              d.change({
                title: d.titles[0] ?? '',
                body: [...d.titles.slice(1), d.fields.body].filter(Boolean).join('\n'),
              })
            }
          />
        ) : (
          <OneTask draft={d} />
        )}
        {d.blocked && <FieldMessage error="Make it one task to keep details and images together." />}
        <PendingImages files={d.pending} onRemove={d.removePending} />
      </fieldset>
      <QuickTaskFooter draft={d} />
    </>
  );
}
