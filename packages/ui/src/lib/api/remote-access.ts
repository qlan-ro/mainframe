import { createRemoteAccessApi } from '@qlan-ro/mainframe-client-core/api/remote-access';
import * as http from './http';
export type {
  TunnelStatus,
  TunnelSaveOutcome,
  TunnelStartResult,
  TunnelConfig,
  PairingResult,
} from '@qlan-ro/mainframe-client-core/api/remote-access';

export const {
  getTunnelStatus,
  startTunnel,
  stopTunnel,
  getTunnelConfig,
  generatePairingCode,
  pairingComplete,
  getDevices,
  removeDevice,
} = createRemoteAccessApi(http);
