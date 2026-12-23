import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { KeyField, keyFailure } from './KeyField';
import { ModeChoice } from './ModeChoice';
import { KEY_LIFETIME, saveVoiceKey, voiceApi } from './voice-client';
import { preferredMode, useVoicePrefs } from './voice-prefs';
import { startVoice, useVoiceUi, type VoiceSubject } from './voice-session';

function useSetup(subject: VoiceSubject, needsKey: boolean) {
  const [mode, setMode] = useState(() => preferredMode(subject.shared));
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (needsKey) await saveVoiceKey(key);
      useVoicePrefs.setState({ agreed: true });
      await startVoice(subject, mode);
    } catch (failure) {
      setError(keyFailure(failure));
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
                : `Voice runs on your own OpenAI account. ${KEY_LIFETIME.again}`}
            </DialogDescription>
          </DialogHeader>
          {first && <ModeChoice mode={mode} change={setMode} testId="voice-setup" />}
          {needsKey && <KeyField value={key} change={setKey} help={KEY_LIFETIME.here} error={error} />}
          {first && (
            <p data-testid="voice-setup-consent" className="text-meta leading-relaxed text-muted-foreground">
              OpenAI receives what you say and, in Live, the agent’s answers. It never receives your files, tool output
              or earlier messages.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" data-testid="voice-setup-cancel" onClick={close}>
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
