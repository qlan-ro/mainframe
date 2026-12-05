import { useLayoutEffect, useRef } from 'react';
import { hasTraceEvents, noteScrollTrace } from '../../thread/scroll-trace-events';
import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { useTranscriptScope } from './transcript-scope';

export function useTraceTurnState(model: TurnModel, open: (key: string) => boolean) {
  const { chatId, ancestors } = useTranscriptScope();
  const previous = useRef(new Map<string, number>());
  const recent = useRef<string[]>([]);
  useLayoutEffect(() => {
    if (ancestors.length || !hasTraceEvents(chatId)) {
      previous.current.clear();
      recent.current = [];
      return;
    }
    const keysInOrder = [...model.turns.keys()];
    const active = model.runningKey ?? keysInOrder[keysInOrder.length - 1];
    const next = new Map<string, number>();
    if (active !== undefined && recent.current[0] !== active) {
      recent.current = [active, ...recent.current.filter((key) => key !== active)].slice(0, 2);
    }
    for (const key of recent.current) {
      const turn = model.turns.get(key);
      if (!turn) continue;
      const running = Number(turn.running);
      const live = Number(turn.live);
      const expanded = Number(open(key));
      const flags = running * 4 + live * 2 + expanded;
      if (previous.current.get(key) !== flags) noteScrollTrace(chatId, 'turn.state', key, running, live, expanded);
      next.set(key, flags);
    }
    previous.current = next;
  });
}

export function useTraceExplored(turnKey: string, steps: readonly Step[], open: boolean) {
  const { chatId, ancestors } = useTranscriptScope();
  const previous = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (ancestors.length || !hasTraceEvents(chatId)) {
      previous.current = undefined;
      return;
    }
    const groups = open ? steps.filter((step) => step.type === 'group') : [];
    const signature = JSON.stringify(groups.map((group) => [group.key, group.units.length]));
    if (
      signature !== previous.current &&
      (groups.length > 0 || (previous.current !== undefined && previous.current !== '[]'))
    ) {
      noteScrollTrace(chatId, 'turn.explored', turnKey, groups.length);
    }
    previous.current = signature;
  }, [ancestors, chatId, open, steps, turnKey]);
}
