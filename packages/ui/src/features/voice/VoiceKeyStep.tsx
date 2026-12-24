import { Button } from '@/components/ui/button';
import type { WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { useVoiceKey } from './use-voice-key';
import { openPage } from './voice-actions';

const TEXT = {
  unavailable: 'A voice key can only be added in Mainframe on a Mac, because you approve it there.',
  waiting: 'Waiting for you. Enter your OpenAI key in the approval window, then approve.',
  declined: 'You declined, so nothing was saved.',
  expired: 'Nobody answered in ten minutes, so nothing was saved.',
  failed: 'That didn’t work, so nothing was saved.',
};

interface Props {
  worker: WorkerChoice;
  onSaved: () => void;
}

/** Asks for the key in the approval window. This page never sees it. */
export function VoiceKeyStep({ worker, onSaved }: Props) {
  const { state, ask, show, consent } = useVoiceKey(worker, onSaved);
  const { kind } = state;
  const fresh = kind === 'idle' || kind === 'asking';
  const problem = 'problem' in state ? state.problem : undefined;
  return (
    <div className="grid gap-2" data-testid="voice-key-step">
      <p role="status" className="text-meta leading-relaxed text-muted-foreground">
        {fresh
          ? `You enter your OpenAI key in a separate window. ${worker.label} keeps it until you remove it.`
          : TEXT[kind]}
      </p>
      {problem && (
        <p role="alert" className="text-meta text-fail">
          {problem}
        </p>
      )}
      {kind === 'waiting' ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          data-testid="voice-key-show-window"
          onClick={() => void show(state.request)}
        >
          Show the window
        </Button>
      ) : (
        kind !== 'unavailable' && (
          <span className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={kind === 'asking'}
              data-testid="voice-key-enter"
              onClick={() => void ask()}
            >
              {fresh ? 'Enter key…' : 'Try again'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="voice-key-get"
              onClick={() => openPage('keys')}
            >
              Get a key
            </Button>
          </span>
        )
      )}
      {consent}
    </div>
  );
}
