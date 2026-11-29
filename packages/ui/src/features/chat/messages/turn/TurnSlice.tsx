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
import { StepEntry, useSteps } from './StepList';
import { TextUnit } from './TextUnit';
import { WorkHeader, workId } from './WorkHeader';
import { TranscriptScopeProvider, useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';

function useEntries(slice: MessageSlice): ReactNode[] {
  const turn = useTurnSelector(({ model }) => model.turns.get(slice.turnKey), undefined);
  const open = useTurnSelector((state) => state.open(slice.turnKey), true);
  const ordered = useMemo(
    () => [...slice.work, ...slice.markers, ...slice.answer].sort((a, b) => a.index - b.index),
    [slice.work, slice.markers, slice.answer],
  );
  const expandSteps = useTurnSelector((state) => state.expandSteps(slice.turnKey), false);
  const steps = useSteps(ordered, turn?.running, expandSteps);
  useTraceExplored(slice.turnKey, steps, open);
  const entries: ReactNode[] = [];
  if (slice.hiddenPromptEvent)
    entries.push(
      <Marker key="hidden-prompt" variant="separator" className="mf-tr-divider">
        <MarkerContent>{slice.hiddenPromptEvent}</MarkerContent>
      </Marker>,
    );
  if (slice.header && turn) entries.push(<WorkHeader key="header" turn={turn} />);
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
            <StepEntry step={step} turnKey={slice.turnKey} tail={turn?.lastMessageId === slice.messageId} />
          )}
        </div>,
      );
    }
  }
  return entries;
}

function SliceBody({ slice }: { slice: MessageSlice }) {
  const entries = useEntries(slice);
  const final = useThreadMessagesSelector((messages) => messages[messages.length - 1]?.id === slice.messageId);
  const empty = entries.length === 0 && !slice.footer;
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
      // Never empty for real: the virtualized list can't measure a zero-height row.
      className={cn(
        'flex min-w-0 flex-col',
        empty && 'h-px',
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
