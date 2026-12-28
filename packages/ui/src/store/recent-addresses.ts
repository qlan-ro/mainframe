import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

const ADDRESSES_MAX = 6;
const PLACES_MAX = 30;

/** Names under which pages put sign-in secrets in an address. */
const SECRET = /(?:token|secret|password|passwd|session|signature|credential|api_?key|auth|jwt|^sig$|^code$|^key$)/i;

interface RecentAddressesState {
  /** Newest first, by worker, project and folder. The place used last comes last. */
  places: Record<string, string[]>;
  remember: (place: string, address: string) => void;
}

const parameters = (text: string) => [...new URLSearchParams(text.replace(/^#?\/?[^?=&]*\?/, '').replace(/^#/, ''))];

/** An address that carries a sign-in is not written to disk. */
function mayKeep(address: string): boolean {
  const { username, password, search, hash } = new URL(address);
  if (username || password) return false;
  return ![...parameters(search), ...parameters(hash)].some(([name]) => SECRET.test(name));
}

export const useRecentAddresses = create<RecentAddressesState>()(
  persist(
    (set) => ({
      places: {},
      remember: (place, address) => {
        if (!mayKeep(address)) return;
        set(({ places: { [place]: known = [], ...others } }) => {
          const kept = Object.entries(others).slice(1 - PLACES_MAX);
          const addresses = [address, ...known.filter((entry) => entry !== address)].slice(0, ADDRESSES_MAX);
          return { places: Object.fromEntries([...kept, [place, addresses]]) };
        });
      },
    }),
    { name: 'mf:recent-addresses', version: 1, storage: guardedStorage() },
  ),
);
