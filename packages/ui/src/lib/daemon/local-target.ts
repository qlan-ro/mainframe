import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';

export function buildSyntheticLocal(port: number): DaemonMeta {
  return { id: 'local', kind: 'local', label: 'This Mac', host: `127.0.0.1:${port}` };
}

export function buildLocalTarget(port: number): DaemonTarget {
  return { id: 'local', kind: 'local', label: 'This Mac', baseUrl: `http://127.0.0.1:${port}`, token: null };
}

/** A worker's name in the middle of a sentence. */
export const workerInSentence = (label: string) => (label === 'This Mac' ? 'this Mac' : label);
