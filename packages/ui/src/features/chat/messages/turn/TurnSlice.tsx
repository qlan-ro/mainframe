import { useTraceExplored } from './use-trace-turn-state';
import { BotThreadName } from '../bot-thread-context';
import { memo, useContext, useMemo, useState, type ReactNode } from 'react';
import { MessagePrimitive } from '@assistant-ui/react';
import { shallow } from 'zustand/shallow';
import { useMessageId, useThreadMessagesSelector } from '../../view-model/message-data';
import type { MessageSlice } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { TraceCollapsible, TraceCollapsibleContent } from '@/components/ui/trace';
import { cn } from '@/lib/utils';
import { EventMarker } from '../../tools/markers/EventMarker';
import { BotExchangesAfter } from '../BotExchanges';
import { CoordinatorForkMarkers } from '../CoordinatorForks';
import { MessageFooter } from '../MessageFooter';
import { MessagePathContextMenu } from '../MessagePathContextMenu';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { StepEntry } from './StepList';
import { TextUnit } from './TextUnit';
import { WorkHeader, workId } from './WorkHeader';
import { TRACE_GUIDE } from './RowDisclosure';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { TranscriptScopeProvider, useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';
import { sameStep, useSliceSteps } from './use-slice-steps';
import { completedRows, endedIn, openerOf } from './slice-late-results';
import { MentionedFiles } from '../../mentioned-files/MentionedFiles';
import { SavedDrafts } from './SavedDrafts';
import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';

function SliceWork({
  id,
  turnKey,
  open,
  className,
  retained,
  children,
}: {
  id?: string;
  turnKey: string;
  open: boolean;
  className: string;
  retained: boolean;
  children: ReactNode;
}) {
  return (
    <div id={id} data-work-turn={turnKey} hidden={!open} className={cn('min-w-0', className)}>
      {retained ? (
        <TraceCollapsible open={open} onOpenChange={ignoreOpenChange} retain={false}>
          <TraceCollapsibleContent inset={false} keepMounted>
            {children}
          </TraceCollapsibleContent>
        </TraceCollapsible>
      ) : (
        children
      )}
    </div>
  );
}

interface WorkStepProps {
  step: Step;
  turnKey: string;
  id?: string;
  open: boolean;
  retained: boolean;
  className: string;
  compact: boolean;
}

/** One of a turn's steps. A turn can hold hundreds, and all but the last stand still while the answer streams. */
const WorkStep = memo(
  function WorkStep({ step, compact, ...work }: WorkStepProps) {
    return (
      <SliceWork {...work}>
        {step.type === 'single' && step.unit.part.type === 'text' ? (
          <TextUnit unit={step.unit} step compact={compact} />
        ) : (
          <StepEntry step={step} turnKey={work.turnKey} />
        )}
      </SliceWork>
    );
  },
  ({ step: before, ...a }, { step: after, ...b }) => sameStep(before, after) && shallow(a, b),
);

function stepEntries(
  slice: MessageSlice,
  step: Step,
  open: boolean,
  ended: string,
  running: boolean,
  retained: boolean,
): ReactNode[] {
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
  const firstWork = slice.header && unit === slice.work[0];
  const id = firstWork ? workId(slice.turnKey) : undefined;
  const leadingProse = running && firstWork && unit.part.type === 'text';
  const workClass = cn(!leadingProse && 'py-0.5', !running && TRACE_GUIDE);
  const work = { id, turnKey: slice.turnKey, open, retained, className: workClass };
  const { part } = unit;
  if (step.type === 'single' && part.type === 'tool-call' && toolKind(part.toolName) === 'html-preview') {
    const wrapWork = (row: ReactNode) =>
      (open || retained) && (
        <SliceWork key={step.key} {...work}>
          {row}
        </SliceWork>
      );
    return [
      <StepEntry key={step.key} step={step} turnKey={slice.turnKey} wrapFallback={wrapWork} />,
      ...(open ? completedRows(step, ended, slice.turnKey) : []),
    ];
  }
  if (!open && !retained) return [];
  return [
    <WorkStep key={step.key} step={step} compact={!leadingProse} {...work} />,
    ...(open ? completedRows(step, ended, slice.turnKey) : []),
  ];
}

const ignoreOpenChange = () => undefined;

function useKeepStepsMounted(open: boolean) {
  const plain = useTranscriptScroll()?.owned === true;
  const [visited, setVisited] = useState(open);
  if (plain && open && !visited) setVisited(true);
  return plain && (open || visited);
}

function useEntries(slice: MessageSlice): ReactNode[] {
  const turn = useTurnSelector(({ model }) => model.turns.get(slice.turnKey), undefined);
  // The running turn has no record yet: its steps show as they come, and its progress indicator says it runs.
  const running = useTurnSelector(({ model }) => model.runningKey === slice.turnKey, false);
  const open = useTurnSelector((state) => running || state.open(slice.turnKey), true);
  const retained = useKeepStepsMounted(open);
  const steps = useSliceSteps(slice);
  const ended = useTurnSelector(({ model }) => endedIn(model, slice.turnKey, steps), '');
  useTraceExplored(slice.turnKey, steps, open);
  const entries: ReactNode[] = [];
  const opener = openerOf(slice);
  if (opener) entries.push(opener);
  if (slice.header && turn && !running) entries.push(<WorkHeader key="header" turn={turn} />);
  for (const step of steps) entries.push(...stepEntries(slice, step, open, ended, running, retained));
  if (slice.footer && !running)
    entries.push(
      <MentionedFiles key="files" units={slice.answer} />,
      <SavedDrafts key="drafts" turnKey={slice.turnKey} />,
    );
  return entries;
}

function SliceBody({ slice }: { slice: MessageSlice }) {
  const entries = useEntries(slice);
  const name = useContext(BotThreadName);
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
        final && slice.header && !running && 'pt-3',
      )}
    >
      {name && slice.startsAnswer && <span className="mb-1 text-body font-medium">{name}</span>}
      <MessagePathContextMenu>{entries}</MessagePathContextMenu>
      {slice.footer && (
        <>
          <MessageFooter hideTime={running} />
          <CoordinatorForkMarkers />
          <BotExchangesAfter />
        </>
      )}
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
