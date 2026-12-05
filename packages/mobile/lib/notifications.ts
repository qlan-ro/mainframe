import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { registerPushToken } from './api';
import { getDeviceId } from './auth';
import { pushTargetChatId } from './push-target';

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

export function setupNotificationHandlers(): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    const chatId = pushTargetChatId(data);
    if (!chatId) return;

    // Reset any pushed chat screens so the back stack stays
    // sessions → chat (rather than chat → chat → ... → chat).
    if (router.canDismiss()) router.dismissAll();
    router.push(`/chat/${chatId}`);
  });

  return () => subscription.remove();
}
