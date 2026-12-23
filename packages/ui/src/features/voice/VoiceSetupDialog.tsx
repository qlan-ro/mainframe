import { useEffect, useId, useState, type FormEvent } from 'react';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { voiceErrorCode } from '@qlan-ro/mainframe-client-core/api/voice';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { openPage } from './voice-actions';
import { saveVoiceKey, voiceApi } from './voice-client';
import { readVoicePrefs, writeVoicePrefs } from './voice-prefs';
import { startVoice, useVoiceUi, type VoiceSubject } from './voice-session';
import { problemText } from './voice-view';

const MODES: readonly { readonly mode: VoiceMode; readonly name: string; readonly text: string }[] = [
  {
    mode: 'live',
    name: 'Live',
    text: 'A voice talks with you and sums up what the agent says. It listens the whole time. About $0.05 a minute.',
  },
  {
    mode: 'exact',
    name: 'Exact',
    text: 'You press to talk, and this computer reads the answer word for word. Under $0.01 a minute.',
  },
];

function ModeChoice({ mode, change }: { mode: VoiceMode; change: (mode: VoiceMode) => void }) {
  const id = useId();
  return (
    <RadioGroup value={mode} onValueChange={(next) => change(next === 'exact' ? 'exact' : 'live')} aria-label="Mode">
      {MODES.map(({ mode: value, name, text }) => (
        <div key={value} className="flex items-start gap-2.5">
          <RadioGroupItem value={value} id={`${id}-${value}`} data-testid={`voice-setup-${value}`} className="mt-0.5" />
          <Label htmlFor={`${id}-${value}`} className="grid gap-0.5 font-normal">
            <span className="text-sm font-medium">{name}</span>
            <span className="text-meta leading-relaxed text-muted-foreground">{text}</span>
          </Label>
        </div>
      ))}
    </RadioGroup>
  );
}

function KeyField({ value, change, error }: { value: string; change: (key: string) => void; error: string | null }) {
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
        Stays in memory on this Mac until Mainframe quits.{' '}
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

const INVALID = 'That does not look like an OpenAI key.';

function useSetup(subject: VoiceSubject, needsKey: boolean) {
  const [mode, setMode] = useState(() => readVoicePrefs().mode);
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (needsKey) await saveVoiceKey(key);
      writeVoicePrefs({ agreed: true });
      await startVoice(subject, mode);
    } catch (failure) {
      const code = voiceErrorCode(failure);
      setError(code === 'voice_invalid_request' ? INVALID : problemText(code));
      setSaving(false);
    }
  }
  return { mode, setMode, key, setKey, error, saving, submit };
}

/** Before the first voice session, and whenever a key is missing. Nothing is recorded until it is confirmed. */
export function VoiceSetupDialog({ subject, reason }: { subject: VoiceSubject; reason: 'first-use' | 'key' }) {
  const first = reason === 'first-use';
  const [needsKey, setNeedsKey] = useState(true);
  const { mode, setMode, key, setKey, error, saving, submit } = useSetup(subject, needsKey);
  useEffect(() => {
    if (!first) return;
    voiceApi.status().then(
      ({ hasKey }) => setNeedsKey(!hasKey),
      (failure: unknown) => console.warn('[voice] key status unavailable', failure),
    );
  }, [first]);
  const close = () => useVoiceUi.setState({ setup: null });
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        data-testid="voice-setup"
        className="sm:max-w-md"
        // The panel takes the focus when voice starts.
        onCloseAutoFocus={(event) => useVoiceUi.getState().focus === 'panel' && event.preventDefault()}
      >
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{first ? `Talk to ${subject.name}` : 'Your OpenAI key'}</DialogTitle>
            <DialogDescription>
              {first
                ? 'Voice runs on your own OpenAI account, and OpenAI bills you. The agent keeps its own model and account.'
                : 'Voice runs on your own OpenAI account. Mainframe asks for the key again after it restarts.'}
            </DialogDescription>
          </DialogHeader>
          {first && <ModeChoice mode={mode} change={setMode} />}
          {needsKey && <KeyField value={key} change={setKey} error={error} />}
          {first && (
            <p data-testid="voice-setup-consent" className="text-meta leading-relaxed text-muted-foreground">
              OpenAI receives what you say and, in Live, the agent’s answers. It never receives your files, tool output
              or earlier messages.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" data-testid="voice-setup-cancel" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" data-testid="voice-setup-start" disabled={saving || (needsKey && !key.trim())}>
              {first ? 'Start talking' : 'Save and start'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
