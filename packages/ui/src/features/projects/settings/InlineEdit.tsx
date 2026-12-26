import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Input } from '@/components/ui/input';

interface Props {
  label: string;
  /** The saved text. */
  value: string;
  /** What is typed so far. The caller keeps it, so it outlives this field. */
  text: string;
  testId: string;
  limit?: number;
  /** Opened to edit one text, so Cancel shows before anything changed. */
  opened?: boolean;
  autoFocus?: boolean;
  change: (text: string) => void;
  cancel: () => void;
  save: (text: string) => Promise<void>;
}

/** A paste is cut at the limit, so this says why the text stops. */
export const fullText = (limit: number) => `A note holds up to ${limit} characters.`;

export function InlineEdit(props: Props) {
  const { label, value, text, testId, limit, opened, autoFocus, change, cancel, save } = props;
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const dirty = text !== value;
  function leave() {
    fail('');
    cancel();
  }
  async function submit() {
    if (!dirty || busy || !text.trim()) return;
    wait(true);
    fail('');
    try {
      await save(text.trim());
    } catch (error) {
      fail(error instanceof Error && error.message ? error.message : 'Couldn’t save. Try again.');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="grid min-w-0 flex-1 gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={text}
          className="min-w-32 flex-1"
          aria-label={label}
          data-testid={testId}
          autoFocus={autoFocus}
          readOnly={busy}
          maxLength={limit}
          onChange={(e) => {
            fail('');
            change(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || busy) return;
            if (e.key === 'Escape') {
              e.stopPropagation();
              leave();
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
        />
        {(dirty || opened) && (
          <>
            <Button variant="outline" data-testid={testId + '-cancel'} disabled={busy} onClick={leave}>
              Cancel
            </Button>
            <Button
              data-testid={testId + '-save'}
              busy={busy}
              error={error}
              disabledReason={!text.trim() ? 'Write something first' : dirty ? undefined : 'Nothing changed'}
              onClick={() => void submit()}
            >
              Save
            </Button>
          </>
        )}
      </div>
      {limit && !error && text.length >= limit && <FieldMessage help={fullText(limit)} />}
    </div>
  );
}
