'use client';

/**
 * Picking from the list. A name gives that model at the chat's effort (clamped); a bar gives the
 * model at that level, as one change. Another provider's row switches the chat in place mid-chat
 * (one request, effort included), or picks that provider before the first message. While a pick
 * is out the picker waits; only that pick's answer ends the wait. A draft never waits: its latest
 * pick outranks one still loading, even a pick that changes nothing.
 */
import { useEffect, useRef, useState } from 'react';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { currentEffort, rowEffort, effortLevels } from './picker-effort';
import type { PickerRow } from './picker-catalog';
import type { ModelPickerProps } from './picker-props';

function useOutstandingPick(draftMode: boolean | undefined) {
  const [pending, setPending] = useState<string | null>(null);
  const out = useRef<object | null>(null);
  useEffect(
    () => () => {
      out.current = null;
    },
    [],
  );

  /** Marks `key` waiting; the returned callback ends this wait and no later one. */
  const begin = (key: string) => {
    const token = {};
    out.current = token;
    if (!draftMode) setPending(key);
    return () => {
      if (out.current !== token) return;
      out.current = null;
      setPending(null);
    };
  };
  const busy = () => out.current != null && !draftMode;
  return { pending, begin, busy };
}

export function usePickerPick(
  props: ModelPickerProps,
  activeId: string,
  currentModelId: string,
  /** After a switch settles, either way: the picker shows the chat's provider again. */
  onSwitched: () => void,
) {
  const { pending, begin, busy } = useOutstandingPick(props.draftMode);

  const elsewhere = (row: PickerRow, effort?: EffortLevel) => {
    if (props.locked && props.switchBlockedReason) return;
    const done = begin(row.key);
    const settled = () => {
      done();
      onSwitched();
    };
    if (!props.locked) return void props.setAdapter(row.adapterId, row.model.id, effort).finally(settled);
    if (!props.onSwitchProvider) return settled();
    props.onSwitchProvider(
      { adapterId: row.adapterId, model: row.model.id, ...(effort ? { tuning: { effort } } : {}) },
      settled,
    );
  };

  const pick = (row: PickerRow, level?: EffortLevel | null) => {
    if (busy()) return;
    const { chat, providerDefaults } = props;
    const staged = props.warning?.request;
    if (staged && staged.kind !== 'feature') {
      props.warning?.cancel();
      if (level == null && (staged.kind === 'effort' || staged.kind === 'both')) {
        const previous = staged.kind === 'effort' ? staged.to : staged.effort;
        if (previous && effortLevels(row.model).includes(previous)) level = previous;
      }
    }
    if (row.adapterId !== activeId) return elsewhere(row, level ?? undefined);
    if (row.model.id === currentModelId) {
      const now = currentEffort(chat, row.model, providerDefaults);
      if (level && (level !== now.level || now.inherited)) return props.setEffort(level);
      // Nothing to write, but the pick still outranks another provider a draft is loading.
      if (props.draftMode) void props.setAdapter(activeId);
      return;
    }
    const given = rowEffort(chat, row.model, providerDefaults);
    const effort = level && (level !== given.level || given.inherited) ? level : undefined;
    let settled: (() => void) | undefined;
    props.setModel(row.model.id, {
      effort,
      onStart: () => {
        settled = begin(row.key);
      },
      onSettled: () => settled?.(),
    });
  };

  return { pending, pick, busy };
}
