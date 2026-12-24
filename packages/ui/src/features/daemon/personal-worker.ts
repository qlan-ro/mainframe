import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { getHost, type HostBridge } from '@/lib/host';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { clearAuthFailure } from '@/lib/daemon/auth-failure-store';
import { configuredOrigin } from '../cloud/account';
import { confirmPairing } from './pair-daemon';

/** Fixed native messages pass through; anything else could carry raw output, so it gets `fallback`. */
export function nativeMessage(error: unknown, fallback: string) {
  const native =
    error && typeof error === 'object' && !(error instanceof Error) && 'code' in error && 'message' in error;
  return native && typeof error.message === 'string' ? error.message : fallback;
}

const PREFIX = 'ssh:';
export const personalId = (workerId: string) => PREFIX + workerId;
export const isPersonalSsh = (id: string) => id.startsWith(PREFIX);
export const nativeId = (id: string) => id.slice(PREFIX.length);
export function native() {
  const api = getHost().personalWorkers;
  if (!api) throw new Error('Use the desktop app to connect over SSH.');
  return api;
}

/** The workers this Mac installed over SSH, personal and project ones. None where the app can't use SSH. */
export async function installedHere() {
  return (
    (await getHost()
      .personalWorkers?.list()
      .catch(() => [])) ?? []
  );
}

function verifiedUrl(baseUrl: string) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(baseUrl))
    throw new Error('The SSH connection could not be verified.');
  return new URL(baseUrl).origin;
}

const opening = new Map<string, Promise<string>>();
async function openForward(id: string) {
  const api = native();
  const summary = (await api.list()).find((w) => w.workerId === id);
  if (!summary) throw new Error('Set up this worker again.');
  const connection = summary.baseUrl ? summary : await api.reconnect(id, configuredOrigin());
  if (connection.workerId !== id || !connection.baseUrl) throw new Error('The worker changed. Set it up again.');
  return verifiedUrl(connection.baseUrl);
}
export function personalWorkerUrl(id: string) {
  const current = opening.get(id);
  if (current) return current;
  const ready = openForward(nativeId(id)).finally(() => opening.delete(id));
  opening.set(id, ready);
  return ready;
}

export function disconnectPersonalWorker(id: string) {
  return native().disconnect(nativeId(id));
}

type StartedWorker = Awaited<ReturnType<NonNullable<HostBridge['personalWorkers']>['start']>>;

/** Starts a personal worker with this app's Cloud address, which it needs to hand chats over. */
export const startPersonal = (workerId: string) => native().start(workerId, configuredOrigin());

/** Trades the pairing code of a started worker for this Mac's access to it, and saves both. */
export async function pairWorker(started: StartedWorker, target: string) {
  const id = personalId(started.workerId);
  const url = verifiedUrl(started.baseUrl);
  const { token, deviceId } = await confirmPairing(url, started.pairingCode, 'Mainframe Desktop');
  const meta: DaemonMeta = { id, host: target, kind: 'remote', label: started.label, device: deviceId };
  await getHost().daemons.setToken(id, token);
  await getHost().daemons.upsert(meta);
  const active = getActiveDaemon();
  if (active.id === id) setActiveDaemon({ ...active, baseUrl: url, token });
  clearAuthFailure(id);
  return meta;
}

/** Sets up `worker` again at the same login. A newer app version replaces the one running there. */
export async function repairWorker(worker: DaemonMeta, label: string) {
  const api = native();
  const target = worker.host;
  const { workerId } = await api.checkServer(target, label || undefined);
  if (personalId(workerId) !== worker.id) throw new Error('The worker changed. Add it as a new worker.');
  await api.install(workerId);
  const started = await startPersonal(workerId);
  try {
    return await pairWorker(started, target);
  } catch {
    await api.disconnect(workerId).catch(() => undefined);
    throw new Error('Couldn’t finish pairing. Check your keychain and free disk space, then try again.');
  }
}
