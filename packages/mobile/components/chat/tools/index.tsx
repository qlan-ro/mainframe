import { memo } from 'react';
import type { ToolCallNode } from '../../../lib/acp/project-tool-call';
import { BashCard } from './BashCard';
import { EditFileCard } from './EditFileCard';
import { WriteFileCard } from './WriteFileCard';
import { ReadFileCard } from './ReadFileCard';
import { SearchCard } from './SearchCard';
import { TaskCard } from './TaskCard';
import { ToolGroupCard } from './ToolGroupCard';
import { PlanCard } from './PlanCard';
import { AskUserQuestionToolCard } from './AskUserQuestionToolCard';
import { WorktreeStatusPill } from './WorktreeStatusPill';
import { DefaultToolCard } from './DefaultToolCard';
import { MCPToolCard } from './MCPToolCard';
import { SchedulePill } from './SchedulePill';
import { RetainScope } from './retained-disclosure';

interface ToolCardRouterProps {
  toolCall: ToolCallNode;
}

export const ToolCardRouter = memo(function ToolCardRouter({ toolCall }: ToolCardRouterProps) {
  if (toolCall.category === 'hidden') return null;
  return (
    <RetainScope id={toolCall.id}>
      <ToolCard toolCall={toolCall} />
    </RetainScope>
  );
});

function ToolCard({ toolCall }: ToolCardRouterProps) {
  const { sourceToolCallId, name, input, result } = toolCall;

  const props = { toolCallId: sourceToolCallId, args: input, result, isError: result?.isError };

  if (name.startsWith('mcp__')) {
    return <MCPToolCard toolName={name} {...props} />;
  }

  switch (name) {
    case 'Bash':
      return <BashCard {...props} />;
    case 'Edit':
      return <EditFileCard {...props} />;
    case 'Write':
      return <WriteFileCard {...props} />;
    case 'Read':
      return <ReadFileCard {...props} />;
    case 'Glob':
    case 'Grep':
      return <SearchCard toolName={name} {...props} />;
    case 'Agent':
    case 'Task':
      return <TaskCard {...props} />;
    case '_ToolGroup':
      return <ToolGroupCard {...props} />;
    case 'ExitPlanMode':
      return <PlanCard {...props} />;
    case 'AskUserQuestion':
      return <AskUserQuestionToolCard {...props} />;
    case 'EnterWorktree':
    case 'ExitWorktree':
      return <WorktreeStatusPill toolName={name} {...props} />;
    case 'ScheduleWakeup':
    case 'CronCreate':
    case 'CronDelete':
    case 'CronList':
    case 'Monitor':
      return <SchedulePill toolName={name as never} {...props} />;
    default:
      return <DefaultToolCard toolName={name} {...props} />;
  }
}
