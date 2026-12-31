import { RowDisclosure } from '../../messages/turn/RowDisclosure';
/** An event tool on the spine: its pill, or an answered question's card (T1g). */
import { useContext, useMemo } from 'react';
import { Activity, Bell, FolderGit2, type LucideIcon } from 'lucide-react';
import { BoltIcon } from '@/components/ui/glyphs';
import {
  AlarmIcon,
  CalendarClockIcon,
  CalendarJobsIcon,
  CalendarRemoveIcon,
  PlanIcon,
  ApprovedPlanIcon,
} from '../../messages/turn/transcript-glyphs';
import { useOwnChatState } from '../../runtime/own-chat-state';
import { EXECUTION_MODE_LABELS } from '@qlan-ro/mainframe-client-core/transcript/messages/execution-mode-labels';
import { useStepDuration } from '../../messages/turn/StepClock';
import { useBackgroundStart } from '../../messages/turn/use-background-start';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { useTranscriptScope } from '../../messages/turn/transcript-scope';
import { NestedSkills, useTurnSelector } from '../../messages/turn/turn-context';
import {
  markerFacts,
  removedSchedule,
  type MarkerFacts,
  type MarkerIcon,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/marker-facts';
import { wasCancelled } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { isQuestionTool, toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { toolRowFacts } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { LazyAutomationCard } from '@/features/assistant-automations/LazyAutomationCard';
import { proposedAutomation } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import { MarkerBodyView } from './MarkerBodyView';
import { MarkerPill } from './MarkerPill';
import { QuestionCard } from './QuestionCard';
import { MoveRequestRow } from '../../messages/turn/MoveRequestRow';
import { ToolRow } from '../../messages/turn/ToolRow';

export const MARKER_ICONS: Record<MarkerIcon, LucideIcon> = {
  skill: BoltIcon,
  plan: PlanIcon,
  'plan-approved': ApprovedPlanIcon,
  wakeup: AlarmIcon,
  'cron-create': CalendarClockIcon,
  'cron-delete': CalendarRemoveIcon,
  'cron-list': CalendarJobsIcon,
  monitor: Activity,
  'worktree-enter': FolderGit2,
  'worktree-leave': FolderGit2,
  'worktree-remove': FolderGit2,
  notification: Bell,
};

export function usePlanMode(): string | undefined {
  const mode = useOwnChatState((state) => state.chatConfig?.permissionMode);
  return mode ? EXECUTION_MODE_LABELS[mode] : undefined;
}

interface MarkerProps {
  unit: TurnUnit;
  part: ToolPart;
  /** In a list of events: a row at the left, not a pill. */
  listed?: boolean;
}

function useMarkerFacts({ unit, part }: Omit<MarkerProps, 'listed'>): { facts: MarkerFacts; duration?: string } {
  const { pendingToolIds, live, cancelled: around = false } = useTranscriptScope();
  const cancelled = wasCancelled({ ...unit, part }, around);
  const ownSkill = useContext(NestedSkills)?.get(part.toolCallId);
  const turnSkill = useTurnSelector(({ model }) => model.skills.get(part.toolCallId), undefined);
  const skill = ownSkill ?? turnSkill;
  const mode = usePlanMode();
  const startedAt = useBackgroundStart(part.toolCallId);
  const monitoring = part.toolName === 'Monitor' && startedAt !== undefined;
  const failedLater = useTurnSelector(
    ({ model }) => part.toolName === 'Monitor' && model.completions.get(part.toolCallId)?.status === 'failed',
    false,
  );
  const schedule = useThreadMessagesSelector((messages) =>
    part.toolName === 'CronDelete' ? removedSchedule(part, messages) : undefined,
  );
  const facts = useMemo(
    () =>
      markerFacts(part, {
        pending: pendingToolIds,
        live,
        cancelled,
        skill,
        mode,
        monitoring,
        failedLater,
        schedule,
      }),
    [part, pendingToolIds, live, cancelled, skill, mode, monitoring, failedLater, schedule],
  );
  const { timing } = toolRowFacts(part, 'success');
  const running = facts.state === 'running';
  const duration = useStepDuration({ timing: monitoring ? { startedAt } : timing, running });
  return { facts, duration: part.toolName === 'Monitor' || running ? duration : undefined };
}

function ToolMarker({ unit, part, listed }: MarkerProps) {
  const { facts, duration } = useMarkerFacts({ unit, part });
  if (listed || (facts.state === 'done' && ['Skill', 'CronDelete', 'Monitor'].includes(part.toolName))) {
    const Icon = MARKER_ICONS[facts.icon];
    return (
      <RowDisclosure
        rowKey={unit.key}
        testId={'chat-marker-' + part.toolName.toLowerCase()}
        name={[facts.label, facts.target].filter(Boolean).join(' ')}
        verb={facts.label}
        target={facts.target}
        mono={facts.mono}
        strongTarget={listed}
        icon={<Icon />}
        receipt={facts.receipt}
        anchor={{ 'data-activity-id': part.toolCallId }}
      >
        {facts.body && <MarkerBodyView body={facts.body} id={part.toolCallId} />}
      </RowDisclosure>
    );
  }
  return (
    <MarkerPill
      rowKey={unit.key}
      testId={`chat-marker-${part.toolName.toLowerCase()}`}
      icon={MARKER_ICONS[facts.icon]}
      label={facts.label}
      target={facts.target}
      hint={facts.hint}
      mono={facts.mono}
      receipt={[facts.receipt, duration].filter(Boolean).join(' · ') || undefined}
      state={facts.state}
      activityId={part.toolCallId}
    >
      {facts.body && <MarkerBodyView body={facts.body} id={part.toolCallId} />}
    </MarkerPill>
  );
}

export function EventMarker({ unit, part, listed }: MarkerProps) {
  if (toolKind(part.toolName) === 'move-request') return <MoveRequestRow unit={unit} part={part} />;
  if (toolKind(part.toolName) === 'automation-proposal')
    return listed || !proposedAutomation(part) ? (
      <ToolRow unit={unit} part={part} />
    ) : (
      <LazyAutomationCard part={part} />
    );
  return isQuestionTool(part.toolName) ? (
    <QuestionCard unit={unit} part={part} />
  ) : (
    <ToolMarker unit={unit} part={part} listed={listed} />
  );
}
