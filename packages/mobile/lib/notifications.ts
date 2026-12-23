import * as Notifications from 'expo-notifications';
import { openPushedChat } from './open-push';
import { pushTargetChatId, pushWorkerId } from './push-target';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** Call it once the screens are up: a tap that started the app is waiting by then. */
export function setupNotificationHandlers(): () => void {
  const handled = new Set<string>();
  const open = ({ notification: { request } }: Notifications.NotificationResponse) => {
    if (handled.has(request.identifier)) return;
    handled.add(request.identifier);
    Notifications.clearLastNotificationResponse();
    const { data } = request.content;
    const chatId = pushTargetChatId(data);
    if (chatId)
      void openPushedChat(chatId, pushWorkerId(data)).catch((e) => console.warn('[push] Could not open the chat:', e));
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(open);
  const waiting = Notifications.getLastNotificationResponse();
  if (waiting) open(waiting);
  return () => subscription.remove();
}
