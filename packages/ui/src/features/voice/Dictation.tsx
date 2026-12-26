import { useEffect, useRef, useState } from 'react';
import { CheckIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InputGroupButton } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';
import { focusComposerOf } from '@/features/chat/composer/focus-composer';
import { ComposerHint } from '@/features/chat/composer/composer-card-context';
import { FILLED, IDLE, ROUND } from '@/features/chat/composer/send/SendButton';
import { useInputLevel } from './platform/input-level';
import { useNoSound } from './use-voice-view';
import { useVoiceTime } from './use-voice-time';
import { applyFix } from './voice-actions';
import { useVoiceSnapshot, useVoiceUi, voiceEngine } from './voice-session';
import { VoiceStateIcon } from './VoiceStateIcon';

/** What a dictation shows in the message box, in one line. */
export function DictationLine() {
  const snapshot = useVoiceSnapshot();
  const { microphoneOn, phase, agentRunning } = snapshot;
  const [recorded, setRecorded] = useState(microphoneOn);
  if (microphoneOn && !recorded) setRecorded(true);
  const { time } = useVoiceTime();
  const silent = useNoSound(snapshot);
  const device = useInputLevel((s) => s.reading?.name);
  const writing = phase === 'working' && (recorded || !agentRunning);
  return (
    <div data-testid="voice-dictation" className="flex min-h-6 flex-wrap items-center gap-x-2 text-muted-foreground">
      <VoiceStateIcon snapshot={snapshot} tone={silent ? 'warning' : 'live'} />
      <span role="status" className="text-foreground">
        {microphoneOn ? 'Recording' : writing ? 'Writing down your words' : 'Connecting'}
      </span>
      {microphoneOn && <span className="tabular-nums">{time}</span>}
      {microphoneOn &&
        (silent ? (
          <>
            <span data-testid="voice-no-sound">Nothing comes from {device}.</span>
            <Button size="xs" variant="outline" className="pointer-events-auto" onClick={() => applyFix('microphone')}>
              Open System Settings
            </Button>
          </>
        ) : (
          <span>Enter when you are done · Esc to discard</span>
        ))}
    </div>
  );
}

const finish = () => void voiceEngine.finishRecording();
const discard = () => void voiceEngine.end();

/** Enter and Esc answer the recording from anywhere in its message box, before the box itself hears them. */
function useDictationKeys(root: React.RefObject<HTMLElement | null>, canDiscard: boolean) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const loose = target === document.body;
      if (event.isComposing || !(loose || root.current?.closest('form')?.contains(target))) return;
      const accepts = event.key === 'Enter' && !event.shiftKey && !target.closest('button');
      if (!accepts && !(event.key === 'Escape' && canDiscard)) return;
      event.preventDefault();
      event.stopPropagation();
      if (accepts) finish();
      else discard();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [root, canDiscard]);
}

/** In place of the microphone and the round button while a dictation goes on. */
export function DictationButtons() {
  const { microphoneOn, phase } = useVoiceSnapshot();
  const root = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  // Once recorded, the words arrive whatever is pressed.
  const canDiscard = microphoneOn || phase !== 'working';
  useDictationKeys(root, canDiscard);
  useEffect(() => {
    const box = root.current?.closest('form') ?? undefined;
    useVoiceUi.setState({ focus: null });
    done.current?.focus();
    return () => {
      if (voiceEngine.getSnapshot().phase === 'off' && box?.isConnected) focusComposerOf(box);
    };
  }, []);
  return (
    <div ref={root} className="flex shrink-0 items-center gap-0.5">
      {canDiscard && (
        <ComposerHint label="Discard the recording">
          <InputGroupButton
            size="icon-sm"
            data-testid="voice-dictation-discard"
            aria-label="Discard the recording"
            className="size-7 shrink-0 rounded-full text-muted-foreground"
            onClick={discard}
          >
            <XIcon className="size-4" />
          </InputGroupButton>
        </ComposerHint>
      )}
      <ComposerHint label="Finish dictation">
        <InputGroupButton
          ref={done}
          size="sm"
          data-testid="voice-dictation-done"
          aria-label="Finish dictation"
          aria-disabled={!microphoneOn}
          className={cn(ROUND, microphoneOn ? FILLED : IDLE)}
          onClick={finish}
        >
          <CheckIcon className="size-4" />
        </InputGroupButton>
      </ComposerHint>
    </div>
  );
}
