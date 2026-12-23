import { Platform } from 'react-native';
import { confirmDevicePairing, fetchDaemonHealth } from '@qlan-ro/mainframe-client-core/api/device-auth';
import { getDeviceUuid } from './device-id';

const UNREACHABLE = 'Couldn’t reach this worker. Check the address, and that remote access is on.';

/** What the system says when a request fails names hosts and sockets, which helps nobody pair. */
const reach = (...request: [url: string, init?: RequestInit]) =>
  fetch(...request).catch(() => {
    throw new Error(UNREACHABLE);
  });

export async function checkWorker(url: string) {
  const health = await fetchDaemonHealth(url, reach);
  if (!health.ok) throw new Error(UNREACHABLE);
}

export async function pairWorker(url: string, pairingCode: string) {
  const clientDeviceId = await getDeviceUuid();
  const pairing = { pairingCode, deviceName: `${Platform.OS} device`, clientDeviceId };
  const { token, deviceId } = await confirmDevicePairing(url, pairing, reach);
  if (!token) throw new Error('The worker didn’t finish pairing. Try again with a new code.');
  return { token, deviceId };
}
