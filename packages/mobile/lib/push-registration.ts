import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { createDeviceAuthApi } from '@qlan-ro/mainframe-client-core/api/device-auth';
import { isDisconnected, useServersStore, type Server } from '../store/servers';
import { ensureAuthReady } from './auth';
import { daemonClient } from './daemon-client';
import { getDeviceUuid } from './device-id';
import { useTokenRevisions } from './token-store';
import { workerClient } from './worker-client';

const WAIT_MS = 8_000;

/** What each worker was last told, by server id. Pairing again changes the worker's token, so it is told again. */
const told = new Map<string, string>();
let pushToken: string | undefined;

const projectId = Constants.expoConfig?.extra?.eas?.projectId;

export type PushPermission = 'unavailable' | 'granted' | 'undetermined' | 'denied';

/** Whether this phone may show what a worker pushes. A build that can't get a push has nothing to ask. */
export async function pushPermission(): Promise<PushPermission> {
  if (!Device.isDevice || !projectId) return 'unavailable';
  return (await Notifications.getPermissionsAsync()).status;
}

/** Android asks only once the app has a channel. */
async function openChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Default',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
  });
}

async function readPushToken(): Promise<string | undefined> {
  if ((await pushPermission()) !== 'granted') return undefined;
  await openChannel();
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

async function tell(server: Server, push: string, deviceId: string): Promise<void> {
  const { token, http } = await workerClient(server, WAIT_MS);
  const registration = JSON.stringify([token, push]);
  if (told.get(server.id) === registration) return;
  await createDeviceAuthApi(http).registerPushToken(deviceId, push);
  told.set(server.id, registration);
}

async function register(): Promise<void> {
  await ensureAuthReady();
  const workers = useServersStore.getState().servers.filter(({ id }) => !isDisconnected(id));
  if (!workers.length) return;
  pushToken ??= await readPushToken();
  if (!pushToken) return;
  const push = pushToken;
  // The worker names a phone by this id when it pairs.
  const deviceId = `mobile-${await getDeviceUuid()}`;
  await Promise.all(
    workers.map((server) =>
      tell(server, push, deviceId).catch((error) =>
        console.warn(`[push] ${server.label} could not be asked to push:`, error),
      ),
    ),
  );
}

let turn = Promise.resolve();
function run() {
  turn = turn.then(register).catch((error) => console.warn('[push] Registration failed:', error));
}

/** Opens the system's own question, which it shows once: after a No only its settings can change the answer. */
export async function askForPush(): Promise<PushPermission> {
  await openChannel();
  const { status } = await Notifications.requestPermissionsAsync();
  if (status === 'granted') run();
  return status;
}

/**
 * Has every paired worker push to this phone, once the person allowed it. Each is told once, and again after a
 * failure when any worker connects.
 */
export function keepPushRegistered(): () => void {
  run();
  const stops = [
    daemonClient.onConnectionChange((connected) => connected && run()),
    useTokenRevisions.subscribe(run),
    useServersStore.subscribe((state, previous) => state.disconnected !== previous.disconnected && run()),
  ];
  return () => stops.forEach((stop) => stop());
}
