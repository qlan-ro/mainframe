/**
 * A tag input over the labels in use. Typing lists the labels that match, and
 * the last row creates the typed one. Only a picked row adds a label: leaving
 * the field keeps its text. A comma-separated text creates several at once, and
 * Backspace in an empty field removes the last label.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useRef, useState, type RefObject } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { PlusIcon, XIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Command, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { matchingLabels, newLabels } from './label-options';

interface LabelAutocompleteProps {
  value: string[];
  onChange: (labels: string[]) => void;
  draft: string;
  onDraftChange: (draft: string) => void;
  /** Asks what to do with typed text that is no label. */
  ask: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  allLabels: string[];
}

function LabelPill({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Badge data-testid={`tasks-label-pill-${label}`} variant="secondary" className="pr-1">
      {label}
      <button
        type="button"
        data-testid={`tasks-label-remove-${label}`}
        aria-label={`Remove ${label}`}
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        className="text-muted-foreground transition-colors hover:text-foreground"
      >
        <XIcon className="size-3" />
      </button>
    </Badge>
  );
}

function LabelRows({
  matches,
  created,
  onPick,
}: {
  matches: string[];
  created: string[];
  onPick: (l: string[]) => void;
}) {
  return (
    <CommandList className="max-h-48">
      {matches.map((label) => (
        <CommandItem
          key={label}
          data-testid={`tasks-label-opt-${label}`}
          value={`label:${label}`}
          onSelect={() => onPick([label])}
        >
          <FadeLabel>{label}</FadeLabel>
        </CommandItem>
      ))}
      {created.length > 0 && (
        <CommandItem data-testid="tasks-label-create" value="create" onSelect={() => onPick(created)}>
          <PlusIcon />
          <FadeLabel>Create {created.map((name) => `'${name}'`).join(', ')}</FadeLabel>
        </CommandItem>
      )}
    </CommandList>
  );
}

export function LabelAutocomplete({
  value,
  onChange,
  draft,
  onDraftChange,
  ask,
  inputRef: input,
  allLabels,
}: LabelAutocompleteProps) {
  const [listing, setListing] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const matches = matchingLabels(draft, allLabels, value);
  const created = newLabels(draft, allLabels, value);
  const open = listing && matches.length + created.length > 0;

  function pick(labels: string[]) {
    onChange([...value, ...labels]);
    onDraftChange('');
    input.current?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Backspace' && !draft && value.length > 0) onChange(value.slice(0, -1));
    if (event.key !== 'Enter' || open) return;
    // Enter in the field never submits the form around it.
    event.preventDefault();
    setListing(true);
  }

  return (
    <Command shouldFilter={false} label="Labels" className="h-auto overflow-visible rounded-md! bg-transparent p-0">
      {/* Above the field: the suggestions open over what is below it. */}
      {ask && (
        <p id="tasks-label-ask" role="alert" className="mb-1.5 text-sm text-fail" data-testid="tasks-label-ask">
          {created.length > 1 ? 'Create these labels or clear the text.' : 'Create this label or clear the text.'}
        </p>
      )}
      <Popover open={open} onOpenChange={setListing}>
        <PopoverAnchor asChild>
          <div
            ref={field}
            className="flex min-h-9 cursor-text flex-wrap items-center gap-1 rounded-md border border-input bg-transparent px-2.5 py-1 shadow-xs focus-within:focus-line-inset dark:bg-input/30"
            onClick={() => input.current?.focus()}
          >
            {value.map((label) => (
              <LabelPill key={label} label={label} onRemove={() => onChange(value.filter((l) => l !== label))} />
            ))}
            <CommandPrimitive.Input
              ref={input}
              data-slot="tasks-label-input"
              data-testid="tasks-label-input"
              value={draft}
              onValueChange={(next) => {
                onDraftChange(next);
                setListing(true);
              }}
              onFocus={() => setListing(true)}
              onKeyDown={onKeyDown}
              aria-invalid={ask}
              aria-describedby={ask ? 'tasks-label-ask' : undefined}
              placeholder={value.length === 0 ? 'Add labels…' : ''}
              className="min-w-20 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          className="w-(--radix-popover-trigger-width) p-1"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (field.current?.contains(event.target as Node)) event.preventDefault();
          }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <LabelRows matches={matches} created={created} onPick={pick} />
        </PopoverContent>
      </Popover>
    </Command>
  );
}
