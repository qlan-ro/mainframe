import { createDeviceRequestsApi } from '@qlan-ro/mainframe-client-core/api/device-requests';
import { showToast } from '../store/toast';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { pushTargetChatId, pushWorkerId } from './push-target';

const COMMAND = 'mfCommand';
const REVIEW = 'mfReview';
const options = { isAuthenticationRequired: true, opensAppToForeground: true };

// Expo sends a broadcast before opening the app on Android versions below 12.
const requiresUnlock = () => Platform.OS === 'ios' || (Platform.OS === 'android' && Platform.Version >= 31);

export async function registerActions() {
  if (!requiresUnlock()) return;
  const reject = { identifier: 'reject', buttonTitle: 'Reject', options: { ...options, isDestructive: true } };
  await Notifications.setNotificationCategoryAsync(REVIEW, [reject]);
  await Notifications.setNotificationCategoryAsync(COMMAND, [
    { identifier: 'allow-once', buttonTitle: 'Allow once', options },
    reject,
  ]);
}

const shows = (body: unknown, command: string) =>
  body === `Wants to run: ${command}` || body === `Wants to run outside the sandbox: ${command}`;

type Content = Pick<Notifications.NotificationContent, 'categoryIdentifier' | 'data' | 'body'>;
export function notificationDecision({ categoryIdentifier, data, body }: Content, action: 'allow-once' | 'reject') {
  const chatId = pushTargetChatId(data);
  const workerId = pushWorkerId(data);
  const requestId = data?.requestId;
  const command = data?.command;
  if (!chatId || !workerId || typeof requestId !== 'string' || !requestId) return;
  if (categoryIdentifier !== COMMAND && categoryIdentifier !== REVIEW) return;
  if (
    action === 'allow-once' &&
    (categoryIdentifier !== COMMAND ||
      data.kind !== 'command' ||
      typeof command !== 'string' ||
      !/^[ -~]{1,80}$/.test(command) ||
      !shows(body, command))
  )
    return;
  return {
    workerId,
    chatId,
    requestId,
    action,
    ...(action === 'allow-once' && typeof command === 'string' ? { command } : {}),
  };
}

/** Sends the answer to the worker the notice came from, whichever is in use. */
export async function sendDecision(decision: NonNullable<ReturnType<typeof notificationDecision>>) {
  const { useServersStore } = await import('../store/servers');
  const { workerClient } = await import('./worker-client');
  const { sentBy } = await import('./open-push');
  const server = sentBy(decision.workerId);
  if (!server || useServersStore.getState().disconnected.includes(server.id)) throw new Error('Worker unavailable');
  const { http } = await workerClient(server, 8000);
  await createDeviceRequestsApi(http).answer(decision);
}

export async function replyToRequest(content: Content, action: 'allow-once' | 'reject') {
  const decision = notificationDecision(content, action);
  if (!decision || !requiresUnlock()) throw new Error('Open the session to answer.');
  await sendDecision(decision);
  showToast(action === 'allow-once' ? 'Allowed once' : 'Request rejected');
}
