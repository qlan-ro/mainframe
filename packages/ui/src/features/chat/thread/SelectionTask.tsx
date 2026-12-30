import { useCallback } from 'react';
import { ListPlus } from 'lucide-react';
import { SelectionToolbar } from '@/components/ui/assistant-ui/quote';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { saveWordsAsTask } from '@/features/tasks/task-from-words';
import { selectedMessageId } from './quote-source';

interface Props {
  port: number;
  projectId: string;
  /** None in a transcript that is no session of its own. */
  chatId: string | undefined;
  /** The selection is in this transcript, which is on screen. */
  shown: boolean;
}

const selectedText = () => window.getSelection()?.toString().trim() ?? '';

/** Makes the selected words a task that links back to their message. */
export function SelectionTask({ port, projectId, chatId, shown }: Props) {
  const side = useSideChatScope();
  const session = side?.parentChatId ?? chatId;
  const chord = useKeybindingsStore(() => chordHint('app.quick-task'));
  const save = () => {
    const text = selectedText();
    if (!text) return;
    const messageId = side ? undefined : selectedMessageId(window.getSelection());
    const title = session && chatControllerRegistry.get(session)?.getState().chatConfig?.title;
    window.getSelection()?.removeAllRanges();
    const from = session ? { chatId: session, messageId, title } : undefined;
    void saveWordsAsTask({ text, from }, { port, projectId });
  };
  const accepts = useCallback(
    () => shown && selectedMessageId(window.getSelection()) !== undefined && selectedText() !== '',
    [shown],
  );
  useShortcutAction('app.quick-task', save, accepts);
  return (
    <SelectionToolbar.Action icon={ListPlus} label="Task" data-testid="chat-selection-task" onClick={save}>
      {chord && <kbd className="rounded-[4px] bg-code-surface px-1 text-xs/[18px] text-muted-foreground">{chord}</kbd>}
    </SelectionToolbar.Action>
  );
}
