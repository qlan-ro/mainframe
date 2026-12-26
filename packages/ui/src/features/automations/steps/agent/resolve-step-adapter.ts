/**
 * Which provider an Agent step's chips describe: the one its run uses. Undefined
 * when that provider is not listed, since another one's defaults would be wrong.
 */
import type { AdapterInfo } from '@qlan-ro/mainframe-types';

/** The daemon runs a step that names no provider on this one (`engine/agent.rs`). */
const DEFAULT_ADAPTER_ID = 'claude';

export function resolveStepAdapter(adapters: AdapterInfo[], adapterId: string | undefined): AdapterInfo | undefined {
  const runsOn = adapterId ?? DEFAULT_ADAPTER_ID;
  return adapters.find((a) => a.id === runsOn);
}
