import { Button } from '@/components/ui/button';
import { useVoiceKey } from './use-voice-key';

const ENDED = {
  declined: 'You declined, so no key was saved.',
  expired: 'Nobody answered in ten minutes, so no key was saved.',
  failed: 'That didn’t work, so no key was saved.',
};

/** Asks for the key in the approval window. This page never sees it. */
export function VoiceKeyStep({ onSaved }: { onSaved: () => void }) {
  const { state, ask, show } = useVoiceKey(onSaved);
  const waiting = state.kind === 'waiting' ? state : null;
  const problem = 'problem' in state ? state.problem : undefined;
  return (
    <div className="grid gap-2" data-testid="voice-setup-key">
      <p role="status" className="text-meta leading-relaxed text-muted-foreground">
        {waiting && 'Enter your OpenAI key in the approval window, then approve.'}
        {(state.kind === 'idle' || state.kind === 'asking') &&
          'Voice needs your OpenAI key. You enter it in a separate window, and Mainframe keeps it in this Mac’s keychain until you remove it.'}
        {state.kind in ENDED && ENDED[state.kind as keyof typeof ENDED]}
      </p>
      {problem && (
        <p role="alert" className="text-meta text-fail">
          {problem}
        </p>
      )}
      {waiting ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          data-testid="voice-setup-show-window"
          onClick={() => void show(waiting.requestId)}
        >
          Show the window
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={state.kind === 'asking'}
          data-testid="voice-setup-add-key"
          onClick={() => void ask()}
        >
          {state.kind in ENDED ? 'Try again' : 'Enter key…'}
        </Button>
      )}
    </div>
  );
}
