import { ALLOWED_EXTERNAL_SCHEMES } from '@qlan-ro/mainframe-types';

const WITHOUT_HOST = new Set(['mailto', 'tel']);
/** The voice panel's way to the one settings page it needs. */
const MICROPHONE = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone';

/** The address to hand to the system, or null for a kind Mainframe does not open. */
export function externalAddress(address: string): string | null {
  if (address === MICROPHONE) return address;
  const url = URL.parse(address);
  const scheme = ALLOWED_EXTERNAL_SCHEMES.find((each) => url?.protocol === `${each}:`);
  if (!url || !scheme) return null;
  return WITHOUT_HOST.has(scheme) || url.href.startsWith(`${scheme}://`) ? url.href : null;
}
