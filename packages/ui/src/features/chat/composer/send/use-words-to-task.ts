import { useCallback, type RefObject } from 'react';
import { useAui } from '@assistant-ui/react';
import { useActiveDraftConfig } from '@/features/sessions/use-active-draft-config';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { saveWordsAsTask } from '@/features/tasks/task-from-words';
import { useChatExtras } from '../../runtime/chat-extras';
import type { LexicalComposerBridge } from '../lexical/lexical-bridge';
import { readLiveComposerState } from '../read-live-composer-state';
import { takeWords, type TextRange } from './take-words';

function selectedIn(field: HTMLTextAreaElement | null, bridge: LexicalComposerBridge | null): TextRange | undefined {
  if (bridge) return bridge.selectedRange();
  if (!field || document.activeElement !== field || field.selectionStart === field.selectionEnd) return undefined;
  return { start: field.selectionStart, end: field.selectionEnd };
}

/** ⌘⇧T on words selected in the message: they leave it once the task is saved. */
export function useWordsToTask(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  bridge: LexicalComposerBridge | null,
): void {
  const { composer } = useAui();
  const port = useKnownDaemonPort();
  const chat = useChatExtras()?.state.chatConfig;
  const draft = useActiveDraftConfig();
  const side = useSideChatScope();
  const projectId = chat ? (chat.noProject ? undefined : chat.projectId) : draft?.projectId;

  const save = () => {
    const range = selectedIn(textareaRef.current, bridge);
    if (!range || !projectId || port === null) return;
    const field = composer.__internal_getRuntime?.() ?? composer;
    const text = readLiveComposerState(field).text.slice(range.start, range.end);
    const chatId = side?.parentChatId ?? chat?.id;
    const from = chatId
      ? { chatId, title: chatControllerRegistry.get(chatId)?.getState().chatConfig?.title }
      : undefined;
    void saveWordsAsTask({ text, from }, { port, projectId, onSaved: () => takeWords(field, range, text) });
  };
  const accepts = useCallback(
    () => !!projectId && port !== null && selectedIn(textareaRef.current, bridge) !== undefined,
    [projectId, port, textareaRef, bridge],
  );
  useShortcutAction('app.quick-task', save, accepts);
}
