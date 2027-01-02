import { FieldMessage } from '@/components/ui/field-feedback';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useProjectSettings } from '../project-settings-store';
import { useUnsavedForm } from '../../shared/use-unsaved-form';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FadeLabel } from '@/components/ui/fade-label';
import type { ReactNode } from 'react';
import { Button, useSavedMoment } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { InstructionDraft } from './use-instruction-draft';
import { fitsBudget, TextBudget } from './TextBudget';

interface InstructionsFieldProps {
  /** The end of the heading's line, once it is on the page. */
  editSlot: HTMLElement | null;
  draft: InstructionDraft;
  /** The saved text, shown when it changed during an edit. */
  latest: string;
  readOnly?: boolean;
  /** In UTF-8 bytes. A longer text from before still opens. */
  maxBytes?: number;
  saveLabel: string;
  saveTestId: string;
  note: ReactNode;
}

export function InstructionConflict({
  latest,
  draft,
}: {
  latest: string;
  draft: Pick<InstructionDraft, 'keep' | 'discard'>;
}) {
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

interface ActionsProps {
  cancel: () => void;
  draft: InstructionDraft;
  fits: boolean;
  label: string;
  testId: string;
}

function Actions({ cancel, draft, fits, label, testId }: ActionsProps) {
  const savedNow = useSavedMoment(draft.saved);
  return (
    <div className="ml-auto flex gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={draft.busy}
        data-testid="project-instructions-cancel"
        onClick={cancel}
      >
        Cancel
      </Button>
      <Button
        size="sm"
        busy={draft.busy}
        saved={draft.saved}
        disabled={!fits || (!draft.dirty && !savedNow)}
        data-testid={testId}
        onClick={() => void draft.save()}
      >
        {label}
      </Button>
    </div>
  );
}

/** Reopen was pressed from another page, so the field opens as it comes up. */
let reopened = false;

export function InstructionsField(props: InstructionsFieldProps) {
  const { draft, latest, readOnly, note, editSlot } = props;
  const [open, setOpen] = useState(() => reopened && draft.dirty);
  useEffect(() => {
    reopened = false;
  });
  const { leave } = useUnsavedForm({
    changed: draft.dirty,
    saving: draft.busy,
    notice: 'Project instructions weren’t saved',
    onClose: () => {
      draft.discard();
      setOpen(false);
    },
    putAway: () => {
      const { text, change } = draft;
      const { projectId, open: openSettings } = useProjectSettings.getState();
      return () => {
        reopened = true;
        change(text);
        setOpen(true);
        if (projectId) openSettings(projectId, 'general');
      };
    },
  });
  return (
    <>
      {editSlot &&
        createPortal(
          <Button
            size="xs"
            variant="outline"
            className="text-foreground"
            data-testid="project-instructions-open"
            onClick={() => setOpen(true)}
          >
            {readOnly ? 'Read' : 'Edit'}
          </Button>,
          editSlot,
        )}
      <FadeLabel>{latest.trim().split('\n')[0] || 'No instructions yet.'}</FadeLabel>
      {readOnly && <p className="text-meta text-muted-foreground">{note}</p>}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) leave();
        }}
      >
        <DialogContent showCloseButton={readOnly} className="max-h-[90vh] overflow-auto">
          <DialogTitle>Project instructions</DialogTitle>
          <DialogDescription>{note}</DialogDescription>
          <Editor {...props} cancel={() => leave()} />
        </DialogContent>
      </Dialog>
    </>
  );
}
function Editor({ cancel, ...props }: InstructionsFieldProps & { cancel: () => void }) {
  const { draft, latest, readOnly, maxBytes = Infinity, saveLabel, saveTestId } = props;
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
          aria-label="Project instructions"
          data-testid="project-instructions-input"
          className="max-h-[50vh] min-h-28"
          placeholder="Write in British English. Keep summaries under five lines."
          disabled={draft.busy}
          value={draft.text}
          onChange={(event) => draft.change(event.target.value)}
        />
      )}
      {!readOnly && !draft.error && (
        <TextBudget text={draft.text} limit={maxBytes} testId="project-instructions-budget" />
      )}
      {draft.stale && <InstructionConflict latest={latest} draft={draft} />}
      <FieldMessage error={draft.stale ? undefined : draft.error} />
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        {!readOnly && !draft.stale && (
          <Actions
            cancel={cancel}
            draft={draft}
            fits={fitsBudget(draft.text, maxBytes)}
            label={saveLabel}
            testId={saveTestId}
          />
        )}
      </div>
    </div>
  );
}
