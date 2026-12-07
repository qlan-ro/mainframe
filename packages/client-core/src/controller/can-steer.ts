import type { AdapterInfo } from '@qlan-ro/mainframe-types';

export function adapterCanSteer(
  adapters: readonly { id: string; capabilities?: AdapterInfo['capabilities'] }[],
  adapterId?: string,
) {
  return adapters.find((adapter) => adapter.id === adapterId)?.capabilities?.steer === true;
}
