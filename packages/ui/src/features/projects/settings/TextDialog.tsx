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
import { Textarea } from '@/components/ui/textarea';
import { useDiscardGuard } from '../../shared/use-discard-guard';
import { Failure } from './Failure';
import { fitsBudget, TextBudget } from './TextBudget';

interface TextDialogProps {
  title: string;
  description: string;
  value: string;
  /** In UTF-8 bytes. A longer text from before still opens. */
  maxBytes?: number;
  testId: string;
  /** The dialog keeps the text and shows the reason when this fails. */
  save: (text: string) => void | Promise<void>;
  close: () => void;
}

/** Edits one text the person keeps for themselves. */
export function TextDialog({ title, description, value, maxBytes = Infinity, testId, save, close }: TextDialogProps) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { leave, keepOpen } = useDiscardGuard({
    changed: text !== value,
    saving: busy,
    body: 'What you wrote here is not saved.',
    onClose: close,
  });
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
  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!busy} onInteractOutside={keepOpen}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label={title}
          data-testid={`${testId}-input`}
          className="max-h-[50vh] min-h-32"
          disabled={busy}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <TextBudget text={text} limit={maxBytes} testId={`${testId}-budget`} />
        <Failure>{error}</Failure>
        <DialogFooter>
          <Button variant="outline" disabled={busy} data-testid={`${testId}-cancel`} onClick={() => leave()}>
            Cancel
          </Button>
          <Button
            disabled={busy || text === value || !fitsBudget(text, maxBytes)}
            data-testid={`${testId}-save`}
            onClick={() => void submit()}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
