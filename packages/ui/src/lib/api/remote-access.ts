import { createRemoteAccessApi } from '@qlan-ro/mainframe-client-core/api/remote-access';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { browserFetch } from './browser-fetch';
import * as http from './http';
export type {
  TunnelStartOptions,
  TunnelStatus,
  TunnelStopOptions,
  TunnelSaveOutcome,
  TunnelStartResult,
  TunnelConfig,
  PairingResult,
} from '@qlan-ro/mainframe-client-core/api/remote-access';

export const { getTunnelStatus, startTunnel, stopTunnel, getTunnelConfig, pairingComplete, getDevices, removeDevice } =
  createRemoteAccessApi(http);

/** This computer's daemon lets a phone use voice only if the app itself asked for its code. */
export async function generatePairingCode({ kind, baseUrl, token }: DaemonTarget) {
  const proof = kind === 'local' ? await getHost().app.getLocalVoiceToken() : token;
  const fixed = createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => proof }, browserFetch);
  return createRemoteAccessApi(fixed).generatePairingCode(0);
}

/** Asks the worker the pairing began on, also after another one became active. */
export function closePairingAddress({ baseUrl, token }: DaemonTarget) {
  const fixed = createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => token }, browserFetch);
  return createRemoteAccessApi(fixed).stopTunnel(0, { pairing: true });
}
