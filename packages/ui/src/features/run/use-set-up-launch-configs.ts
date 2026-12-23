/**
 * Setting up launch configurations is the `/launch-config` command's job. This
 * puts it in the conversation's composer for the user to send.
 */
import { flushSync } from 'react-dom';
import { Settings2 } from 'lucide-react';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { useThreadComposer } from '@/features/chat/composer/thread-composer';
import { emitSurfaceIntent } from '@/store/surface-intents';

export const SET_UP_LAUNCH_LABEL = 'Set up launch configurations';
export const SET_UP_LAUNCH_ICON = Settings2;

const COMMAND = '/launch-config';

/** A command has to open the message, so what was typed goes after it. */
export function withLaunchCommand(text: string): string {
  if (/^\/launch-config(\s|$)/.test(text)) return text;
  return text.trim() === '' ? COMMAND : `${COMMAND} ${text.trimStart()}`;
}

export function useSetUpLaunchConfigs(): () => void {
  const threadComposer = useThreadComposer();
  return () => {
    // The chat may be hidden, and its composer has to be on screen to take the focus.
    flushSync(() => emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' }));
    const composer = threadComposer();
    const text = readLiveComposerState(composer).text;
    const next = withLaunchCommand(text);
    if (next !== text) composer.setText(next);
    focusVisibleComposer();
  };
}
