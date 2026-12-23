import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { InstructionDraft } from './use-instruction-draft';
import { Failure } from './Failure';

interface InstructionsFieldProps {
  labelledBy: string;
  draft: InstructionDraft;
  /** The saved text, shown when it changed during an edit. */
  latest: string;
  readOnly?: boolean;
  maxLength?: number;
  saveLabel: string;
  saveTestId: string;
  note: ReactNode;
}

function Conflict({ latest, draft }: { latest: string; draft: InstructionDraft }) {
  return (
    <div role="alert" className="grid gap-2 text-sm">
      <p>These instructions changed while you were editing. This is the saved version.</p>
      <p className="max-h-40 overflow-auto border-l border-border pl-3 break-words whitespace-pre-wrap text-muted-foreground">
        {latest || 'No instructions'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" data-testid="project-instructions-keep" onClick={draft.keep}>
          Keep editing mine
        </Button>
        <Button size="sm" variant="ghost" data-testid="project-instructions-use-latest" onClick={draft.discard}>
          Discard mine
        </Button>
      </div>
    </div>
  );
}

/** The one Project instructions field. Save appears with the first edit. */
export function InstructionsField(props: InstructionsFieldProps) {
  const { labelledBy, draft, latest, readOnly, maxLength, saveLabel, saveTestId, note } = props;
  return (
    <div className="grid gap-2">
      {readOnly ? (
        <p
          data-testid="project-instructions-text"
          className="max-h-80 overflow-auto text-sm break-words whitespace-pre-wrap text-foreground"
        >
          {latest || 'No instructions yet.'}
        </p>
      ) : (
        <Textarea
          aria-labelledby={labelledBy}
          data-testid="project-instructions-input"
          className="max-h-[50vh] min-h-28"
          placeholder="Write in British English. Keep summaries under five lines."
          maxLength={maxLength}
          disabled={draft.busy}
          value={draft.text}
          onChange={(event) => draft.change(event.target.value)}
        />
      )}
      {draft.stale && <Conflict latest={latest} draft={draft} />}
      <Failure>{!draft.stale && draft.error}</Failure>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{note}</p>
        {draft.dirty && !draft.stale && (
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={draft.busy}
              data-testid="project-instructions-cancel"
              onClick={draft.discard}
            >
              Cancel
            </Button>
            <Button size="sm" disabled={draft.busy} data-testid={saveTestId} onClick={() => void draft.save()}>
              {saveLabel}
            </Button>
          </div>
        )}
        <span role="status" className="text-xs text-muted-foreground empty:hidden">
          {draft.saved && 'Saved'}
        </span>
      </div>
    </div>
  );
}
