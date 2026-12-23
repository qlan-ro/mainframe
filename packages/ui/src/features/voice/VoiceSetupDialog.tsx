import { useEffect, useId, useState, type FormEvent } from 'react';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { voiceApi } from './voice-client';
import { readVoicePrefs, writeVoicePrefs } from './voice-prefs';
import { startVoice, useVoiceUi, type VoiceSubject } from './voice-session';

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

/** The daemon takes a key only with an approval signed in the Mac app, which has no window for it yet. */
function MissingKey() {
  return (
    <p role="alert" data-testid="voice-setup-no-key" className="text-meta text-fail">
      Voice needs your OpenAI key, and this version of Mainframe cannot add one yet.
    </p>
  );
}

/** Before the first voice session, and whenever a key is missing. Nothing is recorded until it is confirmed. */
export function VoiceSetupDialog({ subject, reason }: { subject: VoiceSubject; reason: 'first-use' | 'key' }) {
  const first = reason === 'first-use';
  const [mode, setMode] = useState(() => readVoicePrefs().mode);
  const [missing, setMissing] = useState(!first);
  useEffect(() => {
    if (!first) return;
    voiceApi.status().then(
      ({ hasKey }) => setMissing(!hasKey),
      (failure: unknown) => console.warn('[voice] key status unavailable', failure),
    );
  }, [first]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (missing) return;
    writeVoicePrefs({ agreed: true });
    void startVoice(subject, mode);
  }
  const close = () => useVoiceUi.setState({ setup: null });
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        data-testid="voice-setup"
        className="sm:max-w-md"
        // The panel takes the focus when voice starts.
        onCloseAutoFocus={(event) => useVoiceUi.getState().focus === 'panel' && event.preventDefault()}
      >
        <form className="grid gap-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{first ? `Talk to ${subject.name}` : 'Your OpenAI key'}</DialogTitle>
            <DialogDescription>
              {first
                ? 'Voice runs on your own OpenAI account, and OpenAI bills you. The agent keeps its own model and account.'
                : 'Voice runs on your own OpenAI account.'}
            </DialogDescription>
          </DialogHeader>
          {first && <ModeChoice mode={mode} change={setMode} />}
          {missing && <MissingKey />}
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
            <Button type="submit" data-testid="voice-setup-start" disabled={missing}>
              Start talking
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
