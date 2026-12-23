import { MicIcon, MicOffIcon, VolumeXIcon, XIcon } from 'lucide-react';
import type { VoicePhase, VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { endVoice, voiceEngine } from './voice-session';

const LIVE_ON = new Set<VoicePhase>(['listening', 'working', 'speaking', 'muted']);

export function MuteButton({ snapshot, testId }: { snapshot: VoiceSnapshot; testId: string }) {
  if (snapshot.mode !== 'live' || !LIVE_ON.has(snapshot.phase)) return null;
  const muted = !snapshot.microphoneOn;
  const label = muted ? 'Unmute' : 'Mute';
  return (
    <Hint label={label}>
      <Button
        size="icon-xs"
        variant="ghost"
        data-testid={testId}
        aria-label={label}
        onClick={() => voiceEngine.setMuted(!muted)}
      >
        {muted ? <MicOffIcon className="size-4" /> : <MicIcon className="size-4" />}
      </Button>
    </Hint>
  );
}

/** One press to talk, one to send. */
function TalkButton({ phase }: { phase: VoicePhase }) {
  if (phase === 'listening') {
    return (
      <>
        <Hint label="Discard the recording">
          <Button
            size="icon-xs"
            variant="ghost"
            data-testid="voice-discard"
            aria-label="Discard the recording"
            onClick={() => void voiceEngine.cancelRecording()}
          >
            <XIcon className="size-4" />
          </Button>
        </Hint>
        <Button size="xs" data-testid="voice-talk" onClick={() => void voiceEngine.finishRecording()}>
          Send
        </Button>
      </>
    );
  }
  const can = phase === 'ready' || phase === 'speaking' || phase === 'working';
  if (!can) return null;
  return (
    <Button size="xs" data-testid="voice-talk" onClick={() => void voiceEngine.record()}>
      <MicIcon /> Talk
    </Button>
  );
}

export function VoiceControls({ snapshot }: { snapshot: VoiceSnapshot }) {
  const { mode, phase } = snapshot;
  return (
    <>
      {phase === 'speaking' && (
        <Hint label="Stop talking. The agent keeps working.">
          <Button
            size="icon-xs"
            variant="ghost"
            data-testid="voice-interrupt"
            aria-label="Stop talking"
            onClick={() => voiceEngine.interrupt()}
          >
            <VolumeXIcon className="size-4" />
          </Button>
        </Hint>
      )}
      <MuteButton snapshot={snapshot} testId="voice-mute" />
      {mode === 'exact' && <TalkButton phase={phase} />}
      <Button size="xs" variant="outline" data-testid="voice-end" onClick={() => void endVoice()}>
        {phase === 'connecting' ? 'Cancel' : 'End'}
      </Button>
    </>
  );
}
