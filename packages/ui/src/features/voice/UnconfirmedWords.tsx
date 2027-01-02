import { FadeLabel } from '@/components/ui/fade-label';
import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { Button } from '@/components/ui/button';
import { voiceEngine } from './voice-session';

/** Words that may or may not have reached the chat. Sending them again cannot make a second message. */
export function UnconfirmedWords({ snapshot: { unconfirmed } }: { snapshot: VoiceSnapshot }) {
  if (unconfirmed.length === 0) return null;
  return (
    <div data-testid="voice-unconfirmed" role="alert" className="flex min-w-0 items-center gap-2 text-meta text-fail">
      <FadeLabel className="flex-1">No answer yet to “{unconfirmed.join(' ')}”</FadeLabel>
      <Button
        size="xs"
        variant="outline"
        data-testid="voice-send-again"
        onClick={() => void voiceEngine.retryUnconfirmed()}
      >
        Send again
      </Button>
      <Button
        size="xs"
        variant="ghost"
        data-testid="voice-dismiss-unconfirmed"
        onClick={() => voiceEngine.dismissUnconfirmed()}
      >
        Dismiss
      </Button>
    </div>
  );
}
