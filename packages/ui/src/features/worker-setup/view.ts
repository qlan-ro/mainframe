import { create } from 'zustand';

/** What the host shows. `setupId` is a setup already started; without it the wizard asks its questions. */
export type SetupView =
  | { kind: 'wizard'; setupId?: string; projectId?: string; background?: boolean }
  | { kind: 'pair-by-url'; address?: string };

/** Outside React, so changing worker keeps the wizard open. */
export const useSetupView = create<{ view: SetupView | null }>(() => ({ view: null }));

const show = (view: SetupView | null) => useSetupView.setState({ view });

/** Opens the Add worker wizard. `projectId` starts it on a project worker for that Cloud project. */
export const openWorkerSetup = (options: { projectId?: string; background?: boolean } = {}) =>
  show({ kind: 'wizard', ...options });
export const showSetup = (setupId: string) => show({ kind: 'wizard', setupId });
export const showPairByUrl = (address?: string) => show({ kind: 'pair-by-url', address });
export const closeWorkerSetup = () => show(null);

export function setupOnScreen() {
  const { view } = useSetupView.getState();
  return view?.kind === 'wizard' ? view.setupId : undefined;
}
