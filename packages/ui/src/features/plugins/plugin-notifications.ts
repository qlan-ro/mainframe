import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast, type ToastType } from '@/lib/toast';

const TOAST_TYPES: Record<string, ToastType> = { success: 'success', warning: 'warning', error: 'error' };

/** Toasts what a plugin reports, such as a task closed over open dependencies. Mount once at the app root. */
export function installPluginNotificationSubscriber(): () => void {
  return daemonWs.onEvent((event) => {
    if (event.type !== 'plugin.notification') return;
    const { title, body, level = '' } = event;
    mfToast({ type: TOAST_TYPES[level] ?? 'info', title, description: body });
  });
}
