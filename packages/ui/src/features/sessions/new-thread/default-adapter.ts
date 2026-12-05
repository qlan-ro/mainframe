/**
 * resolveDefaultAdapterId — which adapter a brand-new draft starts on.
 */
import type { AdapterInfo } from '@qlan-ro/mainframe-types';

/** Last-resort adapter when no default is configured and nothing is installed yet. */
const FALLBACK_ADAPTER_ID = 'claude';

export function resolveDefaultAdapterId(
  defaultAdapterId: string | null | undefined,
  adapters: readonly AdapterInfo[],
): string {
  return defaultAdapterId ?? adapters.find((a) => a.installed)?.id ?? FALLBACK_ADAPTER_ID;
}
