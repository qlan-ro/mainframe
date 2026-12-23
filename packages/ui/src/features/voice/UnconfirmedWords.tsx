import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { Button } from '@/components/ui/button';
import { voiceEngine } from './voice-session';

/** Words that may or may not have reached the chat. Sending them again cannot make a second message. */
export function UnconfirmedWords({ snapshot: { unconfirmed } }: { snapshot: VoiceSnapshot }) {
  if (unconfirmed.length === 0) return null;
  return (
    <div data-testid="voice-unconfirmed" role="alert" className="flex min-w-0 items-center gap-2 text-meta text-fail">
      <span className="min-w-0 flex-1 truncate" title={unconfirmed.join('\n')}>
        No answer yet to “{unconfirmed.join(' ')}”
      </span>
      <Button
        size="xs"
        variant="outline"
        data-testid="voice-send-again"
        onClick={() => void voiceEngine.retryUnconfirmed()}
      >
        Send again
      </Button>
    </div>
  );
}
