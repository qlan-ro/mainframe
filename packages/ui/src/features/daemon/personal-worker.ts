import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { clearAuthFailure } from '@/lib/daemon/auth-failure-store';
import { confirmPairing } from './pair-daemon';
import type { UseDaemonRegistryResult } from './use-daemon-registry';

const PREFIX = 'ssh:';
export const isPersonalSsh = (id: string) => id.startsWith(PREFIX);
export const nativeId = (id: string) => id.slice(PREFIX.length);
export function native() {
  const api = getHost().personalWorkers;
  if (!api) throw new Error('Use the desktop app to connect over SSH.');
  return api;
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
  const connection = summary.baseUrl ? summary : await api.reconnect(id);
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

export async function installWorker(
  registry: UseDaemonRegistryResult,
  target: string,
  label: string,
  repair?: DaemonMeta,
) {
  const existing = registry.daemons.find((d) => isPersonalSsh(d.id) && d.host === target);
  if (existing && existing.id !== repair?.id)
    throw new Error('This worker is already paired. Choose it in Account and workers.');
  const api = native();
  const setup = await api.setup(target, label || undefined);
  const id = PREFIX + setup.workerId;
  try {
    if (repair && id !== repair.id) throw new Error('The worker changed. Add it as a new worker.');
    const url = verifiedUrl(setup.baseUrl);
    const { token, deviceId } = await confirmPairing(url, setup.pairingCode, 'Mainframe Desktop');
    await registry.add({ id, host: target, kind: 'remote', label: setup.label, device: deviceId }, token);
    clearAuthFailure(id);
    return { id, label: setup.label };
  } catch {
    await api.disconnect(setup.workerId).catch(() => undefined);
    throw new Error('Couldn’t finish pairing. Check your keychain and try again.');
  }
}
