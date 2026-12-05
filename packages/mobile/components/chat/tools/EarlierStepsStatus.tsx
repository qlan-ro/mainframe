import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Spin } from '../../ui/spin';
import { useEarlierSteps } from './EarlierSteps';

export type EarlierState = 'idle' | 'loading' | 'failed';

/**
 * Loading a subagent's earlier steps when its card opens. A windowed chat can hold the card only as context
 * for the steps after its floor: opening it loads the rest. The card commits as open, with its progress,
 * before the load starts: the load re-renders the transcript, and that work must not be able to hold the
 * card's own reaction back.
 */
export function useEarlierStepsLoad(agentId: string) {
  const [state, setState] = useState<EarlierState>('idle');
  const earlier = useEarlierSteps();
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      alive.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const load = useCallback(() => {
    if (!earlier || state === 'loading') return;
    setState('loading');
    timer.current = setTimeout(() => {
      timer.current = null;
      void earlier
        .load(agentId)
        .catch(() => false)
        .then((loaded) => {
          // Nothing left to retry when the steps arrived, or the transcript no longer holds the card as context.
          const failed = !loaded && earlier.isPartial(agentId);
          if (alive.current) setState(failed ? 'failed' : 'idle');
        });
    }, 0);
  }, [earlier, state, agentId]);

  /** Call as the card opens. */
  const onOpen = useCallback(() => {
    if (earlier?.isPartial(agentId)) load();
  }, [earlier, agentId, load]);

  return { state, load, onOpen };
}

/** The loading line and the retry button of an open subagent. */
export function EarlierStepsStatus({ state, onRetry }: { state: EarlierState; onRetry: () => void }) {
  return (
    <>
      {state === 'loading' ? (
        <View testID="mf-task-group-loading" accessibilityLiveRegion="polite" className="flex-row items-center gap-2">
          <Spin size={12} />
          <Text className="text-mv-text-3 text-mv-12">Loading earlier steps…</Text>
        </View>
      ) : null}
      {state === 'failed' ? (
        <Pressable
          testID="mf-task-group-retry"
          accessibilityRole="button"
          accessibilityLabel="Retry loading earlier steps"
          onPress={onRetry}
        >
          <Text className="text-mv-red text-mv-12">Couldn’t load earlier steps. Tap to retry</Text>
        </Pressable>
      ) : null}
    </>
  );
}
