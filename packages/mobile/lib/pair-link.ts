import { create } from 'zustand';

export function parsePairLink(path: string) {
  try {
    const link = new URL(path);
    const raw = link.searchParams.get('address');
    const code = link.searchParams.get('code');
    if (!/^mainframe:\/\/pair\/?\?/i.test(path) || !raw || !code || !/^[a-z0-9]{6}$/i.test(code)) return null;
    if (link.searchParams.getAll('address').length !== 1 || link.searchParams.getAll('code').length !== 1) return null;
    const address = new URL(raw);
    if (
      address.protocol !== 'https:' ||
      address.username ||
      address.password ||
      address.pathname !== '/' ||
      address.search ||
      address.hash
    )
      return null;
    return { address: address.origin, code: code.toUpperCase() };
  } catch {
    return null;
  }
}

interface PairLink {
  scan?: ReturnType<typeof parsePairLink>;
  /** Scanned with this app's camera. A link opened from outside is checked by the person before it pairs. */
  scannedHere?: boolean;
  revision: number;
}

export const usePairLink = create<PairLink>(() => ({ revision: 0 }));
export function receivePairLink(path: string) {
  usePairLink.setState((s) => ({ scan: parsePairLink(path), scannedHere: false, revision: s.revision + 1 }));
}
