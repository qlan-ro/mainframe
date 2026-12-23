import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { registerPushToken } from './api';
import { getDeviceId } from './auth';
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

export async function registerForPushNotifications(): Promise<string | null> {
  if (!Device.isDevice) {
    console.warn('[push] Must use physical device for push notifications');
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    console.warn('[push] Permission not granted');
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) {
    console.warn('[push] No EAS projectId found in app config');
    return null;
  }

  const tokenData = await Notifications.getExpoPushTokenAsync({ projectId });

  const deviceId = await getDeviceId();
  if (deviceId) {
    try {
      await registerPushToken(deviceId, tokenData.data);
    } catch (e) {
      console.warn('[push] Failed to register push token with daemon:', e);
    }
  }

  return tokenData.data;
}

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
