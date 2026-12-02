import { useTraceExplored } from './use-trace-turn-state';
import { memo, useMemo, type ReactNode } from 'react';
import { MessagePrimitive } from '@assistant-ui/react';
import { useMessageId, useThreadMessagesSelector } from '../../view-model/message-data';
import type { MessageSlice } from '../../view-model/turn/types';
import { cn } from '@/lib/utils';
import { EventMarker } from '../../tools/markers/EventMarker';
import { MessageFooter } from '../MessageFooter';
import { MessagePathContextMenu } from '../MessagePathContextMenu';
import { toolKind } from '../../view-model/turn/tool-kind';
import { GroupProgress } from './TurnProgress';
import { StepEntry } from './StepList';
import { TextUnit } from './TextUnit';
import { WorkHeader, workId } from './WorkHeader';
import { TRACE_GUIDE } from './RowDisclosure';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { TranscriptScopeProvider, useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';
import { useSliceSteps } from './use-slice-steps';
import { completedRows, endedIn, openerOf } from './slice-late-results';
import type { Step } from '../../view-model/turn/group-steps';

/**
 * A step's entries: the answer's text, an event marker, or (while the turn is open) the step and its late ends. A
 * finished turn's steps sit under its record; a running turn has none, so its steps start on the column's edge, with
 * its text and its progress indicator.
 */
function stepEntries(slice: MessageSlice, step: Step, open: boolean, ended: string, running: boolean): ReactNode[] {
  const unit = step.type === 'single' ? step.unit : step.units[0]!;
  if (slice.answer.includes(unit))
    return [
      <div key={unit.key} className="min-w-0">
        <TextUnit unit={unit} />
      </div>,
    ];
  if (slice.markers.includes(unit) && unit.part.type === 'tool-call')
    return [
      <div key={unit.key} className="min-w-0 py-[3px]">
        <EventMarker unit={unit} part={unit.part} />
      </div>,
    ];
  const wrapWork = (row: ReactNode) =>
    open && (
      <div
        key={step.key}
        id={slice.header && unit === slice.work[0] ? workId(slice.turnKey) : undefined}
        data-work-turn={slice.turnKey}
        className={cn('min-w-0 py-0.5', !running && TRACE_GUIDE)}
      >
        {row}
      </div>
    );
  const { part } = unit;
  if (step.type === 'single' && part.type === 'tool-call' && toolKind(part.toolName) === 'html-preview')
    return [
      <StepEntry key={step.key} step={step} turnKey={slice.turnKey} wrapFallback={wrapWork} />,
      ...(open ? completedRows(step, ended, slice.turnKey) : []),
    ];
  if (!open) return [];
  const row = part.type === 'text' ? <TextUnit unit={unit} step /> : <StepEntry step={step} turnKey={slice.turnKey} />;
  return [
    wrapWork(step.type === 'group' ? <GroupProgress stepKey={step.key}>{row}</GroupProgress> : row),
    ...completedRows(step, ended, slice.turnKey),
  ];
}

function useEntries(slice: MessageSlice): ReactNode[] {
  const turn = useTurnSelector(({ model }) => model.turns.get(slice.turnKey), undefined);
  // The running turn has no record yet: its steps show as they come, and its progress indicator says it runs.
  const running = useTurnSelector(({ model }) => model.runningKey === slice.turnKey, false);
  const open = useTurnSelector((state) => running || state.open(slice.turnKey), true);
  // The steps that begin in this message: a run of calls may take in the next messages' calls too, and a run that
  // began in an earlier message has taken this one's (`use-slice-steps.ts`).
  const steps = useSliceSteps(slice);
  const ended = useTurnSelector(({ model }) => endedIn(model, slice.turnKey, steps), '');
  useTraceExplored(slice.turnKey, steps, open);
  const entries: ReactNode[] = [];
  const opener = openerOf(slice);
  if (opener) entries.push(opener);
  if (slice.header && turn && !running) entries.push(<WorkHeader key="header" turn={turn} />);
  for (const step of steps) entries.push(...stepEntries(slice, step, open, ended, running));
  return entries;
}

function SliceBody({ slice }: { slice: MessageSlice }) {
  const entries = useEntries(slice);
  const running = useTurnSelector(({ model }) => model.runningKey === slice.turnKey, false);
  const final = useThreadMessagesSelector((messages) => messages[messages.length - 1]?.id === slice.messageId);
  const empty = entries.length === 0 && !slice.footer;
  const owned = useTranscriptScroll()?.owned === true;
  return (
    <MessagePrimitive.Root
      data-testid="chat-assistant-message"
      data-message-id={slice.messageId}
      data-trace-row-kind={
        slice.header
          ? 'turn-header'
          : slice.answer.length
            ? 'answer'
            : slice.work.length
              ? 'work'
              : slice.hiddenPromptEvent || slice.markers.length
                ? 'notification-divider'
                : undefined
      }
      data-tr-message
      // Where the turn's record goes once it is over.
      data-running-turn={running && slice.header ? slice.turnKey : undefined}
      // Never empty for real on the virtualized list, which can't measure a zero-height row. The plain list can: a
      // message whose calls a run before it took draws nothing, and a row of them must not add up to a gap.
      className={cn(
        'flex min-w-0 flex-col',
        empty && !owned && 'h-px',
        slice.footer && !final && 'pb-1',
        final && slice.header && 'pt-3',
      )}
    >
      <MessagePathContextMenu>{entries}</MessagePathContextMenu>
      {slice.footer && <MessageFooter hideTime={running} />}
    </MessagePrimitive.Root>
  );
}

export const TurnSlice = memo(function TurnSlice({ slice }: { slice: MessageSlice }) {
  const parent = useTranscriptScope();
  const messageId = useMessageId();
  const live = useTurnSelector(({ model }) => model.turns.get(slice.turnKey)?.live ?? false, true);
  const scope = useMemo(() => ({ ...parent, messageId, live }), [parent, messageId, live]);
  return (
    <TranscriptScopeProvider value={scope}>
      <SliceBody slice={slice} />
    </TranscriptScopeProvider>
  );
});
