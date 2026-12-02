/**
 * A delegated task's read-only steps inside its row.
 *
 * Bounded to the latest `TASK_CHAT_WINDOW` messages; when more exist, a line
 * counts them and opens the full chat. Lazy-loaded and mounted only while the
 * row is open: mounting is what attaches the child's stream (`useTaskChat`).
 */
import { PanelRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OwnFiles } from '@/features/workspace-chat/OwnFiles';
import { AgentWorldProvider } from '../messages/turn/agent-world';
import { AgentSteps, type AgentStepsProps } from '../messages/turn/AgentSteps';
import { BodyNote } from '../tools/bodies/Surface';
import { OwnChatStateProvider } from '../runtime/own-chat-state';
import { useTaskChat, type TaskChatView } from './use-task-chat';

export interface TaskChatStepsProps extends Omit<AgentStepsProps, 'messages' | 'before' | 'after' | 'startsLate'> {
  chatId: string;
  taskId: string;
  /** Opens the child chat; absent while its list row has not loaded. */
  onOpen?: () => void;
}

function EarlierMessages({ count, taskId, onOpen }: { count: number; taskId: string; onOpen?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="mf-tr-meta min-w-0 flex-1 truncate text-muted-foreground">
        {count} earlier {count === 1 ? 'message' : 'messages'}
      </span>
      <Button
        data-testid={`chat-tool-delegate-task-open-full-${taskId}`}
        variant="ghost"
        size="xs"
        disabled={onOpen == null}
        onClick={onOpen}
        className="text-muted-foreground"
      >
        <PanelRight />
        Open full chat
      </Button>
    </div>
  );
}

function emptyText(loadState: TaskChatView['loadState']): string {
  if (loadState.type === 'error') return "Couldn't load the task's chat.";
  return loadState.type === 'ready' ? 'No messages yet.' : "Loading the task's chat…";
}

export function TaskChatSteps({ chatId, taskId, onOpen, ...steps }: TaskChatStepsProps) {
  const view = useTaskChat(chatId);
  const note = view.messages.length === 0 || view.loadState.type === 'error' ? emptyText(view.loadState) : undefined;
  return (
    <div data-testid={`chat-tool-delegate-task-transcript-${taskId}`} className="min-w-0">
      <AgentWorldProvider value={view.world}>
        <OwnChatStateProvider value={view.state}>
          <OwnFiles chatId={chatId}>
            <AgentSteps
              {...steps}
              messages={view.messages}
              startsLate={view.hiddenCount > 0}
              chatId={chatId}
              pendingToolIds={view.pendingToolIds}
              before={
                <>
                  {view.hiddenCount > 0 && <EarlierMessages count={view.hiddenCount} taskId={taskId} onOpen={onOpen} />}
                  {note && <BodyNote testId={`chat-tool-delegate-task-empty-${taskId}`}>{note}</BodyNote>}
                </>
              }
            />
          </OwnFiles>
        </OwnChatStateProvider>
      </AgentWorldProvider>
    </div>
  );
}
