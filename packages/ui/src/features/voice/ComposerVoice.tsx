import { useContext, useEffect, useRef } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { AudioLinesIcon } from 'lucide-react';
import { InputGroupButton } from '@/components/ui/input-group';
import { ComposerHint } from '@/features/chat/composer/composer-card-context';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { BotThreadName } from '@/features/chat/messages/bot-thread-context';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { askForVoice, useVoiceIsHere, useVoiceUi } from './voice-session';
import { VoicePanel } from './VoicePanel';

function useVoiceChat() {
  const threadId = useActiveThreadId();
  const botName = useContext(BotThreadName);
  const title = useAuiState((s) => s.threadListItem?.title);
  const controller = threadId ? chatControllerRegistry.get(threadId) : undefined;
  return { controller, name: botName ?? title ?? 'the agent', here: useVoiceIsHere(controller) };
}

/** Unsent words go after whatever the composer already holds. */
function useTakeDraft(controller: ReturnType<typeof useVoiceChat>['controller']) {
  const aui = useAui();
  const drafts = useVoiceUi((s) => s.drafts);
  useEffect(() => {
    if (!controller) return;
    const ids = [...new Set([controller.getThreadId(), controller.getDaemonId()])].filter((id) => drafts[id]);
    if (ids.length === 0) return;
    const composer = aui.composer;
    composer.setText(
      [readLiveComposerState(composer).text, ...ids.map((id) => drafts[id])].filter(Boolean).join('\n\n'),
    );
    useVoiceUi.setState((s) => ({
      drafts: Object.fromEntries(Object.entries(s.drafts).filter(([id]) => !ids.includes(id))),
    }));
  }, [aui, controller, drafts]);
}

/** In the message box: the panel while voice is on in this chat. */
export function ComposerVoicePanel() {
  const { controller, name, here } = useVoiceChat();
  useTakeDraft(controller);
  return here ? <VoicePanel name={name} /> : null;
}

/** Beside Send: starts voice in this chat. The panel replaces it. */
export function ComposerVoiceButton() {
  const aui = useAui();
  const { controller, name, here } = useVoiceChat();
  const button = useRef<HTMLButtonElement>(null);
  const focus = useVoiceUi((s) => s.focus);
  useEffect(() => {
    if (focus !== 'button' || here || !button.current) return;
    useVoiceUi.setState({ focus: null });
    button.current.focus();
  }, [focus, here]);
  if (!controller || here) return null;
  const create = () => aui.threadListItem.initialize();
  return (
    <ComposerHint label="Talk to the agent">
      <InputGroupButton
        ref={button}
        size="icon-sm"
        data-testid="chat-composer-voice"
        aria-label={`Talk to ${name}`}
        className="size-7 shrink-0 rounded-full text-muted-foreground"
        onClick={() => void askForVoice({ controller, name, create })}
      >
        <AudioLinesIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}
