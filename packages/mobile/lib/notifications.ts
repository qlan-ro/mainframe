import { registerActions, replyToRequest } from './request-actions';
import * as Notifications from 'expo-notifications';
import { useChatsStore } from '../store/chats';
import { activeServer } from '../store/servers';
import { openPushedChat, openPushedRun, openPushedSessions } from './open-push';
import { rememberNotice } from './pushed-request';
import { isAboutSessions, pushTargetChatId, pushTargetRunId, pushWorkerId } from './push-target';

/** Whether the push is about the chat on screen. Another worker can have a copy of it under the same id. */
function isOnScreen(data: Record<string, unknown> | null | undefined): boolean {
  const chatId = pushTargetChatId(data);
  if (chatId === null || chatId !== useChatsStore.getState().focusedChatId) return false;
  const sender = pushWorkerId(data);
  const active = activeServer()?.workerId;
  return !sender || !active || sender === active;
}

Notifications.setNotificationHandler({
  handleNotification: async ({ request }) => {
    const show = !isOnScreen(request.content.data);
    return {
      shouldShowAlert: show,
      shouldPlaySound: show && request.content.data?.type !== 'automation_failed',
      shouldSetBadge: false,
      shouldShowBanner: show,
      shouldShowList: show,
    };
  },
});

/** Call it once the screens are up: a tap that started the app is waiting by then. */
export function setupNotificationHandlers(): () => void {
  void registerActions().catch(() => {});
  const handled = new Set<string>();
  const open = ({ actionIdentifier, notification: { request } }: Notifications.NotificationResponse) => {
    if (handled.has(request.identifier)) return;
    handled.add(request.identifier);
    Notifications.clearLastNotificationResponse();
    const { data } = request.content;
    const chatId = pushTargetChatId(data);
    const runId = pushTargetRunId(data);
    if (runId) void openPushedRun(runId, pushWorkerId(data)).catch(() => console.warn('[push] Could not open the run'));
    if (isAboutSessions(data))
      void openPushedSessions(pushWorkerId(data)).catch(() => console.warn('[push] Could not open the sessions'));
    if (!chatId) return;
    const show = () => {
      rememberNotice(request.content);
      return openPushedChat(chatId, pushWorkerId(data)).catch(() => console.warn('[push] Could not open the chat'));
    };
    if (actionIdentifier === 'allow-once' || actionIdentifier === 'reject') {
      void replyToRequest(request.content, actionIdentifier).catch(show);
    } else void show();
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(open);
  const waiting = Notifications.getLastNotificationResponse();
  if (waiting) open(waiting);
  return () => subscription.remove();
}
