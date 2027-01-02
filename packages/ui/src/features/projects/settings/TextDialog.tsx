import { FieldMessage } from '@/components/ui/field-feedback';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useUnsavedForm } from '../../shared/use-unsaved-form';
import { InstructionConflict } from './InstructionsField';
import { fitsBudget, TextBudget } from './TextBudget';

interface TextDialogProps {
  title: string;
  compareInstructions?: boolean;
  /** Shown over the text, where the title alone doesn't say which one it is. */
  label?: string;
  description: string;
  value: string;
  /** In UTF-8 bytes. A longer text from before still opens. */
  maxBytes?: number;
  testId: string;
  /** The dialog keeps the text and shows the reason when this fails. */
  save: (text: string) => void | Promise<void>;
  close: () => void;
}

function useSave({ save, close, value, compareInstructions }: TextDialogProps) {
  const [base, setBase] = useState(value);
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (compareInstructions && text === value && (base !== value || error)) {
    setBase(value);
    setError('');
  }
  function edit(next: string) {
    setText(next);
    setError('');
  }
  function accept(next: string) {
    setBase(value);
    edit(next);
  }
  const conflict =
    compareInstructions && base !== value && text !== value
      ? { keep: () => accept(text), discard: () => accept(value) }
      : undefined;
  async function submit() {
    if (conflict) return;
    setBusy(true);
    setError('');
    try {
      await save(text);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save this.');
      setBusy(false);
    }
  }
  return { text, edit, busy, error, submit, conflict };
}

/** Edits one text the person keeps for themselves. */
export function TextDialog(props: TextDialogProps) {
  const { title, label, description, value, maxBytes = Infinity, testId, close } = props;
  const form = useSave(props);
  const { text, edit, busy, error, conflict } = form;
  const { leave, keepOpen, shown } = useUnsavedForm({
    changed: text !== value,
    saving: busy,
    notice: `${title} ${title.endsWith('s') ? 'weren’t' : 'wasn’t'} saved`,
    onClose: close,
  });
  return (
    <Dialog open={shown} onOpenChange={(open) => !open && leave()}>
      <DialogContent
        className="max-h-[90vh] overflow-auto sm:max-w-lg"
        showCloseButton={false}
        onInteractOutside={keepOpen}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {label && <Label htmlFor={`${testId}-input`}>{label}</Label>}
          <Textarea
            id={`${testId}-input`}
            aria-label={label ? undefined : title}
            data-testid={`${testId}-input`}
            className="max-h-[50vh] min-h-32"
            disabled={busy}
            value={text}
            onChange={(event) => edit(event.target.value)}
          />
        </div>
        {!error && <TextBudget text={text} limit={maxBytes} testId={`${testId}-budget`} />}
        {conflict ? <InstructionConflict latest={value} draft={conflict} /> : <FieldMessage error={error} />}
        <SaveActions form={form} props={props} leave={leave} />
      </DialogContent>
    </Dialog>
  );
}

function SaveActions({
  form,
  props,
  leave,
}: {
  form: ReturnType<typeof useSave>;
  props: TextDialogProps;
  leave: () => void;
}) {
  const { testId, value, maxBytes = Infinity } = props;
  const { text, busy, conflict, submit, error } = form;
  return (
    <DialogFooter>
      <Button variant="outline" disabled={busy} data-testid={`${testId}-cancel`} onClick={() => leave()}>
        Cancel
      </Button>
      {!conflict && (
        <Button
          busy={busy}
          disabled={!fitsBudget(text, maxBytes)}
          disabledReason={text === value ? 'Nothing changed' : undefined}
          data-testid={`${testId}-save`}
          onClick={() => void submit()}
        >
          {error ? 'Try again' : 'Save'}
        </Button>
      )}
    </DialogFooter>
  );
}
