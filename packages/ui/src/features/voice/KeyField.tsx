import { useId } from 'react';
import { voiceErrorCode } from '@qlan-ro/mainframe-client-core/api/voice';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { openPage } from './voice-actions';
import { problemText } from './voice-view';

/** Why a key was not saved. */
export function keyFailure(failure: unknown): string {
  const code = voiceErrorCode(failure);
  return code === 'voice_invalid_request' ? 'That does not look like an OpenAI key.' : problemText(code);
}

interface Props {
  value: string;
  change: (key: string) => void;
  /** Where the key goes and for how long. */
  help: string;
  error: string | null;
}

export function KeyField({ value, change, help, error }: Props) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>OpenAI key</Label>
      <Input
        id={id}
        type="password"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        placeholder="sk-…"
        value={value}
        aria-invalid={error !== null}
        aria-describedby={`${id}-help`}
        data-testid="voice-setup-key"
        onChange={(event) => change(event.target.value)}
      />
      <p id={`${id}-help`} className="text-meta text-muted-foreground">
        {help}{' '}
        <button
          type="button"
          data-testid="voice-setup-get-key"
          className="rounded-sm text-primary hover:underline focus-visible:focus-line"
          onClick={() => openPage('keys')}
        >
          Get a key
        </button>
      </p>
      {error && (
        <p role="alert" data-testid="voice-setup-error" className="text-meta text-fail">
          {error}
        </p>
      )}
    </div>
  );
}
