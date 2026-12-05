import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { buildTurnPresentation } from '../lib/compact/build-turn-presentation';
import { resolveFind, type FindResolution } from '../lib/compact/find';
import { automaticallyFolded, turnIsOpen } from '../lib/compact/turn-state';
import type { MessagePresentation, TurnPresentation } from '../lib/compact/turn-types';
import { liveAssistantId } from '../lib/turn-settled';
import type { ForkPoint } from '../lib/fork-point';
import { anyOpen, useDisclosureStore } from '../store/disclosure';
import type { CompactTranscriptValue } from '../components/chat/compact/CompactTranscriptContext';

export interface CompactModel {
  value: CompactTranscriptValue;
  /** The messages that draw something, in order: a message folded into a group or a closed turn is not a row. */
  rows: DisplayMessage[];
  resolve: (messageId: string, itemId?: string) => FindResolution;
  /** Fork points moved to the row that draws the end of their run. */
  forkPoints: (points: ReadonlyMap<string, ForkPoint> | undefined) => ReadonlyMap<string, ForkPoint> | undefined;
  /** The row that draws the latest assistant turn, while the chat runs it. */
  liveRowId: string | undefined;
}

/** Whether a message draws anything given which turns are open. */
export function rowVisible(
  presentation: MessagePresentation,
  isOpen: (turnKey: string) => boolean,
  model: TurnPresentation,
) {
  if (presentation.native) return true;
  return presentation.units.some((unit) => {
    if (!unit.work || !unit.turnKey || isOpen(unit.turnKey)) return true;
    const turn = model.turns.get(unit.turnKey);
    return !!turn && turn.available && turn.firstWorkKey === unit.key;
  });
}

const NONE = Object.freeze({}) as Record<string, never>;

interface Options {
  enabled: boolean;
  chatId?: string;
  isWorking?: boolean;
  /** The tool call a permission gate is waiting on. */
  pendingToolItemId?: string;
  backgroundAgent?: boolean;
}

/**
 * The Compact transcript's model for a chat's messages, with the fold state of its provider turns. Called
 * unconditionally and does nothing while Compact is off.
 */
export function useCompactModel(messages: readonly DisplayMessage[], options: Options): CompactModel | null {
  const { enabled, chatId = '', isWorking = false, pendingToolItemId, backgroundAgent = false } = options;
  const pendingToolIds = useMemo(() => new Set(pendingToolItemId ? [pendingToolItemId] : []), [pendingToolItemId]);
  const model = useMemo(
    () =>
      enabled
        ? buildTurnPresentation(messages, { isRunning: isWorking, rootThreadId: chatId, ancestors: [], pendingToolIds })
        : null,
    [enabled, messages, isWorking, chatId, pendingToolIds],
  );
  // Subscribed only while Compact is on, so a card toggle in Detailed does not re-render the list.
  const values = useDisclosureStore((state) => (enabled ? state.values : NONE));
  const choices = useDisclosureStore((state) => (enabled ? state.turns : NONE));
  const invalid = useDisclosureStore((state) => (enabled ? state.invalid : NONE));

  // The turns that fold on their own are derived while rendering, so a finished chat opens already folded.
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const nextFolded = model
    ? automaticallyFolded(folded, {
        turns: model.turns,
        choices,
        invalid,
        innerOpen: (turn) => anyOpen(values, turn.innerKeys),
        backgroundAgent,
      })
    : folded;
  if (nextFolded !== folded) setFolded(nextFolded);

  useEffect(() => {
    const unreliable = [...(model?.turns.values() ?? [])].filter((turn) => turn.invalid).map((turn) => turn.key);
    if (unreliable.length) useDisclosureStore.getState().invalidate(unreliable);
  }, [model]);

  const isOpen = useCallback(
    (key: string) => (model ? turnIsOpen(key, model.turns, choices, invalid, nextFolded) : true),
    [model, choices, invalid, nextFolded],
  );
  const toggleTurn = useCallback(
    (key: string) => useDisclosureStore.getState().setTurn(key, isOpen(key) ? 'closed' : 'open'),
    [isOpen],
  );

  return useMemo(() => {
    if (!model) return null;
    const value: CompactTranscriptValue = { model, isOpen, toggleTurn, chatId, pendingToolIds, running: isWorking };
    const rows = messages.filter((message) => {
      const presentation = model.messagesById.get(message.id);
      return !presentation || rowVisible(presentation, isOpen, model);
    });
    const visible = new Set(rows.map((row) => row.id));
    return {
      value,
      rows,
      resolve: (messageId, itemId) => resolveFind(model, isOpen, messageId, itemId),
      liveRowId: isWorking ? liveAssistantId(rows) : undefined,
      forkPoints: (points) => {
        if (!points) return points;
        // A run of assistant messages offers Fork on its last message, which may not be drawn: move it
        // to the last message of the run that is.
        const moved = new Map<string, ForkPoint>();
        let drawn: string | undefined;
        messages.forEach((message, index) => {
          if (message.type === 'assistant') {
            if (visible.has(message.id)) drawn = message.id;
            const point = points.get(message.id);
            if (point && drawn) moved.set(drawn, point);
          }
          if (message.type === 'user' || index === messages.length - 1) drawn = undefined;
        });
        return moved;
      },
    };
  }, [model, isOpen, toggleTurn, chatId, pendingToolIds, isWorking, messages]);
}
