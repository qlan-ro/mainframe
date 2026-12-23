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

/** The system asks a person once: after a refusal only its own settings can change the answer. */
async function allowed(mayAsk: boolean): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'undetermined' || !mayAsk) return status === 'granted';
  return (await Notifications.requestPermissionsAsync()).status === 'granted';
}

async function readPushToken(mayAsk: boolean): Promise<string | undefined> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!Device.isDevice || !projectId) return undefined;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
  if (!(await allowed(mayAsk))) return undefined;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

async function tell(server: Server, push: string, deviceId: string): Promise<void> {
  const { token, http } = await workerClient(server, WAIT_MS);
  const registration = JSON.stringify([token, push]);
  if (told.get(server.id) === registration) return;
  await createDeviceAuthApi(http).registerPushToken(deviceId, push);
  told.set(server.id, registration);
}

async function register(mayAsk: boolean): Promise<void> {
  await ensureAuthReady();
  const workers = useServersStore.getState().servers.filter(({ id }) => !isDisconnected(id));
  if (!workers.length) return;
  pushToken ??= await readPushToken(mayAsk);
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

/**
 * Has every paired worker push to this phone. Each is told once, and again after a failure when any worker
 * connects. Permission is asked for only once a worker has connected.
 */
export function keepPushRegistered(): () => void {
  let turn = Promise.resolve();
  const run = (mayAsk: boolean) => {
    turn = turn.then(() => register(mayAsk)).catch((error) => console.warn('[push] Registration failed:', error));
  };
  run(false);
  const stops = [
    daemonClient.onConnectionChange((connected) => connected && run(true)),
    useTokenRevisions.subscribe(() => run(false)),
    useServersStore.subscribe((state, previous) => state.disconnected !== previous.disconnected && run(false)),
  ];
  return () => stops.forEach((stop) => stop());
}
