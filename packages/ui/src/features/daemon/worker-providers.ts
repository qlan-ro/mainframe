import type { DaemonMeta, WorkerProvider, WorkerProviderStatus } from '@qlan-ro/mainframe-types';
import { isPersonalSsh, native, nativeId } from './personal-worker';

export type WorkerRef = Pick<DaemonMeta, 'id' | 'host'>;

export const PROVIDER_NAMES: Record<WorkerProvider, string> = { claude: 'Claude Code', codex: 'Codex' };
export const PROVIDERS = Object.keys(PROVIDER_NAMES) as WorkerProvider[];

/** Acts only on the worker this Mac set up for this entry, at the same SSH login. */
async function verifiedWorker(meta: WorkerRef) {
  if (!isPersonalSsh(meta.id)) throw new Error('Providers can be set up only on a personal SSH worker.');
  const api = native();
  const workerId = nativeId(meta.id);
  const known = (await api.list()).find((w) => w.workerId === workerId);
  if (!known || known.target !== meta.host) throw new Error('The worker changed. Set it up again.');
  return { api, workerId };
}

export async function workerProviders(meta: WorkerRef): Promise<WorkerProviderStatus[]> {
  const { api, workerId } = await verifiedWorker(meta);
  return api.providers(workerId);
}

export async function installWorkerProvider(meta: WorkerRef, provider: WorkerProvider) {
  const { api, workerId } = await verifiedWorker(meta);
  return api.installProvider(workerId, provider);
}

export async function openWorkerSignIn(meta: WorkerRef, provider: WorkerProvider, onExit: () => void) {
  const { api, workerId } = await verifiedWorker(meta);
  const { attachTerminal } = await import('@/features/terminal/create-terminal');
  return attachTerminal((id, handlers) => api.signIn(workerId, provider, { id, cols: 80, rows: 24 }, handlers), onExit);
}

/** Fixed native messages pass through; anything else gets a generic line. */
export function providerError(error: unknown, fallback: string) {
  const native =
    error && typeof error === 'object' && !(error instanceof Error) && 'code' in error && 'message' in error;
  if (native && typeof error.message === 'string') return error.message;
  if (error instanceof Error && /^(The worker changed|Providers can be set up)/.test(error.message))
    return error.message;
  return fallback;
}
