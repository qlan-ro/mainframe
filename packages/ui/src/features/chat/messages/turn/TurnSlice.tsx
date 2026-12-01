import { useTraceExplored } from './use-trace-turn-state';
import { memo, useMemo, type ReactNode } from 'react';
import { MessagePrimitive } from '@assistant-ui/react';
import { useMessageId, useThreadMessagesSelector } from '../../view-model/message-data';
import type { MessageSlice } from '../../view-model/turn/types';
import { cn } from '@/lib/utils';
import { Marker, MarkerContent } from '@/components/ui/marker';
import { EventMarker } from '../../tools/markers/EventMarker';
import { MessageFooter } from '../MessageFooter';
import { MessagePathContextMenu } from '../MessagePathContextMenu';
import { StepEntry } from './StepList';
import { TextUnit } from './TextUnit';
import { WorkHeader, workId } from './WorkHeader';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { TranscriptScopeProvider, useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';
import { useSliceSteps } from './use-slice-steps';
import { CompletedRow, FinishedOpener } from './LateResults';
import type { Step } from '../../view-model/turn/group-steps';
import type { TurnModel } from '../../view-model/turn/types';

/** The calls of a slice's work whose work ended after their turn, as one string: a row re-renders only when it moves. */
function endedIn(model: TurnModel, slice: MessageSlice): string {
  if (!model.completions.size) return '';
  return slice.work
    .flatMap(({ part }) =>
      part.type === 'tool-call' && model.completions.has(part.toolCallId) ? [part.toolCallId] : [],
    )
    .join(' ');
}

const stepCalls = (step: Step): string[] =>
  (step.type === 'single' ? [step.unit] : step.units).flatMap(({ part }) =>
    part.type === 'tool-call' ? [part.toolCallId] : [],
  );

function useEntries(slice: MessageSlice): ReactNode[] {
  const turn = useTurnSelector(({ model }) => model.turns.get(slice.turnKey), undefined);
  // The running turn has no record yet: its steps show as they come, and its progress indicator says it runs.
  const running = useTurnSelector(({ model }) => model.runningKey === slice.turnKey, false);
  const open = useTurnSelector((state) => running || state.open(slice.turnKey), true);
  // The steps that begin in this message: a run of calls may take in the next messages' calls too, and a run that
  // began in an earlier message has taken this one's (`use-slice-steps.ts`).
  const steps = useSliceSteps(slice);
  const ended = useTurnSelector(({ model }) => endedIn(model, slice), '');
  useTraceExplored(slice.turnKey, steps, open);
  const entries: ReactNode[] = [];
  // What woke the agent for this turn: the work that ended, by name, or the hidden prompt's own words.
  if (slice.opens)
    entries.push(<FinishedOpener key="hidden-prompt" ends={slice.opens} fallback={slice.hiddenPromptEvent} />);
  else if (slice.hiddenPromptEvent)
    entries.push(
      <Marker key="hidden-prompt" variant="separator" className="mf-tr-divider">
        <MarkerContent>{slice.hiddenPromptEvent}</MarkerContent>
      </Marker>,
    );
  if (slice.header && turn && !running) entries.push(<WorkHeader key="header" turn={turn} />);
  for (const step of steps) {
    const unit = step.type === 'single' ? step.unit : step.units[0]!;
    if (slice.answer.includes(unit)) {
      entries.push(
        <div key={unit.key} className="min-w-0">
          <TextUnit unit={unit} />
        </div>,
      );
    } else if (slice.markers.includes(unit) && unit.part.type === 'tool-call') {
      entries.push(
        <div key={unit.key} className="min-w-0 py-[3px]">
          <EventMarker unit={unit} part={unit.part} />
        </div>,
      );
    } else if (open) {
      entries.push(
        <div
          key={step.key}
          id={slice.header && unit === slice.work[0] ? workId(slice.turnKey) : undefined}
          data-work-turn={slice.turnKey}
          className="min-w-0 pl-5.5"
        >
          {unit.part.type === 'text' ? (
            <TextUnit unit={unit} step />
          ) : (
            <StepEntry step={step} turnKey={slice.turnKey} />
          )}
        </div>,
      );
      // Work the step started that ended after the turn: its row stays with the step that started it.
      if (ended)
        for (const call of stepCalls(step))
          if (ended.split(' ').includes(call))
            entries.push(
              <div key={`completed:${call}`} data-work-turn={slice.turnKey} className="min-w-0 pl-5.5">
                <CompletedRow call={call} />
              </div>,
            );
    }
  }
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
      {slice.footer && <MessageFooter />}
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
