import { create } from 'zustand';
import { mfToast } from '@/lib/toast';

/** What the host shows. `setupId` is a setup already started; without it the wizard asks its questions. */
export type SetupView = { setupId?: string; projectId?: string; background?: boolean };

/** Outside React, so changing worker keeps the wizard open. */
export const useSetupView = create<{ view: SetupView | null }>(() => ({ view: null }));

const show = (view: SetupView | null) => useSetupView.setState({ view });

/** Opens the Add worker wizard. `projectId` starts it on a project worker for that Cloud project. */
export const openWorkerSetup = (options: { projectId?: string; background?: boolean } = {}) => show({ ...options });

export const setupToast = (id: string) => 'worker-setup-' + id;

export function showSetup(setupId: string) {
  mfToast.dismissIfActive(setupToast(setupId));
  show({ setupId });
}
export const closeWorkerSetup = () => show(null);

export const setupOnScreen = () => useSetupView.getState().view?.setupId;
