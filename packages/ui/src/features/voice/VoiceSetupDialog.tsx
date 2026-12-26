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
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';

import { voiceApi } from './voice-client';
import { VoiceKeyStep } from './VoiceKeyStep';
import { useVoicePrefs } from './voice-prefs';
import {
  startVoice,
  useVoiceIsHere,
  useVoiceSnapshot,
  useVoiceUi,
  voiceEngine,
  type VoiceSubject,
} from './voice-session';

const THIS_MAC = { id: LOCAL_WORKER, label: 'This Mac' };

/** Before the first voice session, and whenever a key is missing. Nothing is recorded until it is confirmed. */
export function VoiceSetupDialog({ subject, reason }: { subject: VoiceSubject; reason: 'first-use' | 'key' }) {
  const first = reason === 'first-use';
  const mode = subject.dictate || subject.shared ? 'exact' : 'live';
  const [needsKey, setNeedsKey] = useState(true);
  const here = useVoiceIsHere(subject.key);
  // The recording the rejected key left untranscribed. Starting anew would drop it.
  const keepsRecording = useVoiceSnapshot().canRetryRecording && here && !first;
  useEffect(() => {
    if (!first) return;
    voiceApi.status().then(
      ({ hasKey }) => setNeedsKey(!hasKey),
      (failure: unknown) => console.warn('[voice] key status unavailable', failure),
    );
  }, [first]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (needsKey) return;
    useVoicePrefs.setState({ agreed: true });
    if (!keepsRecording) return void startVoice(subject, mode);
    useVoiceUi.setState({ setup: null, focus: 'panel' });
    void voiceEngine.retryRecording();
  }
  const close = () => useVoiceUi.setState({ setup: null });
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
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

          {needsKey && <VoiceKeyStep worker={THIS_MAC} onSaved={() => setNeedsKey(false)} />}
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
            <Button
              type="submit"
              data-testid="voice-setup-start"
              disabledReason={needsKey ? 'Enter your OpenAI key first' : undefined}
            >
              {keepsRecording ? 'Transcribe the recording' : subject.dictate ? 'Start dictation' : 'Start talking'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
