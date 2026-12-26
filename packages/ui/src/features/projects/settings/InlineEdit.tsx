import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Failure } from './Failure';

interface Props {
  label: string;
  value: string;
  testId: string;
  limit?: number;
  save: (text: string) => Promise<void>;
  close?: () => void;
}

export function InlineEdit({ label, value, testId, limit, save, close }: Props) {
  const [text, set] = useState(value);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const cancel = () => {
    set(value);
    fail('');
    close?.();
  };
  const dirty = text !== value;
  async function submit() {
    if (!dirty || busy || !text.trim()) return;
    wait(true);
    fail('');
    try {
      await save(text.trim());
      close?.();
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
          autoFocus={!!close}
          readOnly={busy}
          maxLength={limit}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || busy) return;
            if (e.key === 'Escape') {
              e.stopPropagation();
              cancel();
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
        />
        {(dirty || close) && (
          <>
            <Button variant="outline" data-testid={testId + '-cancel'} disabled={busy} onClick={cancel}>
              Cancel
            </Button>
            <Button
              data-testid={testId + '-save'}
              disabled={busy || !dirty || !text.trim()}
              onClick={() => void submit()}
            >
              Save
            </Button>
          </>
        )}
      </div>
      <Failure>{error}</Failure>
    </div>
  );
}
