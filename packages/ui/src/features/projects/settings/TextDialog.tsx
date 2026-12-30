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
import { fitsBudget, TextBudget } from './TextBudget';

interface TextDialogProps {
  title: string;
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

function useSave({ save, close, value }: TextDialogProps) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function edit(next: string) {
    setText(next);
    setError('');
  }
  async function submit() {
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
  return { text, edit, busy, error, submit };
}

/** Edits one text the person keeps for themselves. */
export function TextDialog(props: TextDialogProps) {
  const { title, label, description, value, maxBytes = Infinity, testId, close } = props;
  const { text, edit, busy, error, submit } = useSave(props);
  const { leave, keepOpen, shown } = useUnsavedForm({
    changed: text !== value,
    saving: busy,
    notice: `${title} ${title.endsWith('s') ? 'weren’t' : 'wasn’t'} saved`,
    onClose: close,
  });
  return (
    <Dialog open={shown} onOpenChange={(open) => !open && leave()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false} onInteractOutside={keepOpen}>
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
        <FieldMessage error={error} />
        <DialogFooter>
          <Button variant="outline" disabled={busy} data-testid={`${testId}-cancel`} onClick={() => leave()}>
            Cancel
          </Button>
          <Button
            busy={busy}
            disabled={!fitsBudget(text, maxBytes)}
            disabledReason={text === value ? 'Nothing changed' : undefined}
            data-testid={`${testId}-save`}
            onClick={() => void submit()}
          >
            {error ? 'Try again' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
