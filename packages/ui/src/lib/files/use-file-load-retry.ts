import { useEffect, useEffectEvent, useReducer } from 'react';

export function useFileLoadRetry(openRequest: number | undefined, failed: boolean): number {
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);
  const onOpen = useEffectEvent(() => {
    if (failed) retry();
  });
  useEffect(() => {
    onOpen();
  }, [openRequest]);
  return attempt;
}
