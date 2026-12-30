/**
 * A delegated task's read-only steps inside its row.
 *
 * The child's stream attaches while the row is open, or closed over a running task to say what it does. An expanded live
 * row previews three steps and pages earlier steps on request.
 */
import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
import { PanelRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { OwnFiles } from '@/features/workspace-chat/OwnFiles';
import { AgentWorldProvider } from '../messages/turn/agent-world';
import { AgentSteps, type AgentStepsProps } from '../messages/turn/AgentSteps';
import { BodyNote } from '../tools/bodies/Surface';
import { isRunningFromState } from '../runtime/chat-extras';
import { OwnChatStateProvider } from '../runtime/own-chat-state';
import { AgentDetail } from '../messages/turn/AgentLine';
import { AgentPreview, type AgentPreviewProps } from '../messages/turn/AgentPreview';
import { useTaskChat, useTaskStep, type TaskChatView } from './use-task-chat';

export interface TaskChatStepsProps extends Omit<AgentStepsProps, 'messages' | 'before' | 'after' | 'startsLate'> {
  chatId: string;
  taskId: string;
  fullTranscript?: boolean;
  /** Missing when the delegate result cannot be parsed. */
  onOpen?: () => void;
}

function EarlierMessages({ count, taskId, onOpen }: { count: number; taskId: string; onOpen?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="mf-tr-meta min-w-0 flex-1 text-muted-foreground">
        {count} earlier {count === 1 ? 'message' : 'messages'}
      </span>
      <Button
        data-transcript-desktop-action
        data-testid={`chat-tool-delegate-task-open-full-${taskId}`}
        variant="ghost"
        size="xs"
        disabledReason={onOpen ? undefined : 'This sub-agent can’t be found any more'}
        onClick={onOpen}
        className="text-muted-foreground"
      >
        <PanelRight />
        Open sub-agent
      </Button>
    </div>
  );
}

function LoadLine({ taskId, view }: { taskId: string; view: TaskChatView }) {
  const { type } = view.loadState;
  const empty = view.messages.length === 0;
  const retry = { onRetry: view.retry, testId: `chat-tool-delegate-task-retry-${taskId}` };
  if (type === 'error')
    return (
      <StateRow
        state="failed"
        message="Couldn’t load the sub-agent’s steps"
        reason="The worker didn’t send it"
        {...retry}
      />
    );
  if (!empty) return null;
  if (type !== 'ready') return <StateRow state="loading" message="Loading the sub-agent’s steps…" {...retry} />;
  return <BodyNote testId={`chat-tool-delegate-task-empty-${taskId}`}>No messages yet.</BodyNote>;
}

function EarlierSteps({
  taskId,
  onExpand,
  load,
}: {
  taskId: string;
  onExpand: () => void;
  load?: () => Promise<boolean>;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const onClick = async () => {
    onExpand();
    if (!load) return;
    setLoading(true);
    setError(false);
    try {
      setError(!(await load()));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <Button
        data-transcript-row-action
        data-testid={`chat-tool-delegate-task-earlier-${taskId}`}
        variant="ghost"
        busy={loading}
        error={error ? 'Couldn’t load the earlier steps' : undefined}
        onClick={() => void onClick()}
      >
        Earlier steps
      </Button>
    </>
  );
}

export function TaskChatSteps({ chatId, taskId, onOpen, fullTranscript = false, ...steps }: TaskChatStepsProps) {
  const [expanded, setExpanded] = useState(false);
  const view = useTaskChat(chatId, expanded || fullTranscript);
  const earlier = (
    <EarlierSteps
      taskId={taskId}
      onExpand={() => setExpanded(true)}
      load={view.hasEarlier ? view.loadEarlier : undefined}
    />
  );
  const showEarlier = view.hasEarlier || (!expanded && view.hiddenCount > 0);
  return (
    <div data-testid={`chat-tool-delegate-task-transcript-${taskId}`} className="min-w-0">
      <AgentWorldProvider value={view.world}>
        <OwnChatStateProvider value={view.state}>
          <OwnFiles chatId={chatId} chat={view.state.chatConfig}>
            <AgentSteps
              {...steps}
              asChat={fullTranscript}
              outcome={fullTranscript && isRunningFromState(view.state) ? 'going' : steps.outcome}
              messages={view.messages}
              startsLate={view.hiddenCount > 0}
              chatId={chatId}
              pendingToolIds={view.pendingToolIds}
              previewSteps={steps.outcome === 'going' && !expanded && !fullTranscript ? 3 : undefined}
              earlierSteps={!showEarlier && earlier}
              before={
                <>
                  {showEarlier && earlier}
                  {view.hiddenCount > 0 && <EarlierMessages count={view.hiddenCount} taskId={taskId} onOpen={onOpen} />}
                  <LoadLine taskId={taskId} view={view} />
                </>
              }
            />
          </OwnFiles>
        </OwnChatStateProvider>
      </AgentWorldProvider>
    </div>
  );
}

/** The line under a closed row whose task runs. */
export function RunningTaskPreview({ chatId, ...row }: { chatId: string } & AgentPreviewProps) {
  return <AgentPreview {...row} text={useTaskStep(chatId)} />;
}

/** What a running task does now, on the phone's row. */
export function RunningTaskDetail({ chatId }: { chatId: string }) {
  return <AgentDetail text={useTaskStep(chatId) ?? 'Starting…'} />;
}
