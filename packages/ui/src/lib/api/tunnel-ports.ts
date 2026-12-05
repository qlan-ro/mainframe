import type { PortTunnelsList } from '@qlan-ro/mainframe-types';
import { createTunnelPortsApi } from '@qlan-ro/mainframe-client-core/api/tunnel-ports';
import * as http from './http';

const {
  startPortTunnel,
  stopPortTunnel,
  releasePortTunnel,
  verifyPortTunnelDns,
  listPortTunnels: listTunnels,
} = createTunnelPortsApi(http);

export { startPortTunnel, stopPortTunnel, releasePortTunnel, verifyPortTunnelDns };
export const listPortTunnels: (port: number, signal?: AbortSignal) => Promise<PortTunnelsList> = listTunnels;
