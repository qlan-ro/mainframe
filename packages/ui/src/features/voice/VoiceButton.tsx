import { useEffect, useRef, type ReactElement } from 'react';
import { AudioLinesIcon, MicIcon } from 'lucide-react';
import { InputGroupButton } from '@/components/ui/input-group';
import { ComposerHint } from '@/features/chat/composer/composer-card-context';
import { cn } from '@/lib/utils';
import { useVoiceUi } from './voice-session';

interface Props {
  dictate?: boolean;
  name: string;
  testId: string;
  /** Why voice can't start here. The button stays reachable to say so. */
  off?: string;
  start: () => void;
}

/** Beside Send: starts voice in this chat. The panel replaces it. */
export function VoiceButton({ dictate, name, testId, off, start }: Props): ReactElement {
  const button = useRef<HTMLButtonElement>(null);
  const focus = useVoiceUi((s) => s.focus);
  useEffect(() => {
    if (focus !== 'button' || !button.current) return;
    useVoiceUi.setState({ focus: null });
    button.current.focus();
  }, [focus]);
  const label = dictate ? 'Dictate a message' : `Talk to ${name}`;
  return (
    <ComposerHint label={off ?? label}>
      <InputGroupButton
        ref={button}
        size="icon-sm"
        data-testid={testId}
        aria-label={label}
        aria-disabled={off ? true : undefined}
        className={cn('size-7 shrink-0 rounded-full text-muted-foreground', off && 'cursor-default opacity-50')}
        onClick={() => !off && start()}
      >
        {dictate ? <MicIcon className="size-4" /> : <AudioLinesIcon className="size-4" />}
      </InputGroupButton>
    </ComposerHint>
  );
}
