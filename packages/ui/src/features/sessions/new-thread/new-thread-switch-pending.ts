import { create } from 'zustand';

export const UNPICKED_PROJECT = Symbol('unpicked-project');
export type SwitchTargetProjectId = string | null | typeof UNPICKED_PROJECT;

interface NewThreadSwitchPendingState {
  count: number;
  targetProjectId?: SwitchTargetProjectId;
}

export const useNewThreadSwitchPending = create<NewThreadSwitchPendingState>(() => ({ count: 0 }));
// A newer request invalidates earlier requests even after its switch finishes.
let switchGeneration = 0;

export function beginNewThreadSwitch(projectId: SwitchTargetProjectId) {
  const generation = ++switchGeneration;
  const isCurrent = () => generation === switchGeneration;
  useNewThreadSwitchPending.setState((s) => ({ count: s.count + 1, targetProjectId: projectId }));
  let released = false;
  return {
    isCurrent,
    release: () => {
      if (released) return;
      released = true;
      useNewThreadSwitchPending.setState((s) => ({
        count: Math.max(0, s.count - 1),
        targetProjectId: isCurrent() ? undefined : s.targetProjectId,
      }));
    },
  };
}

/** Hook selector: true while any user-initiated New switch is pending. */
export function useIsNewThreadSwitchPending(): boolean {
  return useNewThreadSwitchPending((s) => s.count > 0);
}

/** Non-hook read, for plain functions outside React render. */
export function isNewThreadSwitchPending(): boolean {
  return useNewThreadSwitchPending.getState().count > 0;
}
