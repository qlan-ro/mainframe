import { useContext, useEffect } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { SendButton } from '@/features/chat/composer/send/SendButton';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { BotThreadName } from '@/features/chat/messages/bot-thread-context';
import { useChatTitle } from '@/features/chat/orchestration/use-session-items';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { chatSubject } from './chat-subject';
import { VoiceButton } from './VoiceButton';
import { DictationButtons, DictationLine } from './Dictation';
import { useVoiceView } from './use-voice-view';
import { askForVoice, useDictating, useVoiceIsHere, useVoiceSnapshot, useVoiceUi } from './voice-session';
import { useStandsForBar, VoicePanel, VoiceWords } from './VoicePanel';

function useVoiceChat() {
  const threadId = useActiveThreadId();
  const botName = useContext(BotThreadName);
  const title = useAuiState((s) => s.threadListItem?.title);
  const controller = threadId ? chatControllerRegistry.get(threadId) : undefined;
  return { controller, botName, name: botName ?? title ?? 'the agent', here: useVoiceIsHere(controller) };
}

/** Unsent words go after whatever the composer already holds. */
function useTakeDraft(controller: ReturnType<typeof useVoiceChat>['controller']) {
  const aui = useAui();
  const drafts = useVoiceUi((s) => s.drafts);
  useEffect(() => {
    if (!controller || drafts !== useVoiceUi.getState().drafts) return;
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
  const dictating = useDictating() && here;
  const empty = useAuiState((s) => !s.composer?.text);
  useStandsForBar(dictating);
  // An empty field shows the line in its own place.
  if (dictating) return empty ? null : <DictationLine />;
  return here ? <VoicePanel inline name={name} /> : null;
}

/** Beside Send: starts voice in this chat. The microphone stays while voice is on, and says so. */
export function ComposerVoiceButton({ live = false }: { live?: boolean }) {
  const aui = useAui();
  const { controller, name, botName, here } = useVoiceChat();
  const listed = useChatTitle(controller?.getDaemonId() ?? '') ?? name;
  const dictating = useDictating();
  if (!controller || (here && live)) return live ? <SendButton ready={false} /> : null;
  if (here && dictating) return null;
  const threadId = controller.getThreadId();
  // Named by its id: another session may be on screen by the time the first words are sent.
  const create = () => aui.threads.item({ id: threadId }).initialize();
  return (
    <VoiceButton
      dictate={!live}
      off={here ? 'End voice before dictating a message' : undefined}
      name={botName ?? 'the agent'}
      testId={live ? 'chat-composer-live' : 'chat-composer-voice'}
      start={() => void askForVoice({ ...chatSubject(controller, listed, create), dictate: !live })}
    />
  );
}

/** In place of the round button, while a dictation goes on in this chat. */
export function useDictationButtons() {
  const { here } = useVoiceChat();
  return useDictating() && here ? <DictationButtons /> : null;
}

/** What stands where the empty field is while voice is on: the spoken words, or the dictation's line. */
export function useVoiceField() {
  const { here } = useVoiceChat();
  const dictating = useDictating();
  const { detail } = useVoiceView(useVoiceSnapshot());
  const empty = useAuiState((s) => !s.composer?.text);
  if (!here || !empty || (detail && !dictating)) return null;
  return (
    <div className="pointer-events-none min-w-0 col-start-1 row-start-1 px-1 pt-1 text-composer-input text-muted-foreground">
      {dictating ? <DictationLine /> : <VoiceWords />}
    </div>
  );
}
