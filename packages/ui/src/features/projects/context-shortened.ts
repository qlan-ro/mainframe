import type { ContextPart } from '@qlan-ro/mainframe-client-core';
import { shortenedNote } from '@qlan-ro/mainframe-client-core/projects/turn-context';
import { mfToast } from '@/lib/toast';

const KEY = 'mf:context-shortened:';
/** For when nothing can be stored. */
const told = new Map<string, string>();

function remember(key: string, parts: string) {
  told.set(key, parts);
  try {
    if (parts) localStorage.setItem(KEY + key, parts);
    else localStorage.removeItem(KEY + key);
  } catch {
    // It is told again after a restart.
  }
}

function toldBefore(key: string): string {
  try {
    return told.get(key) ?? localStorage.getItem(KEY + key) ?? '';
  } catch {
    return '';
  }
}

/** Says once which texts are sent only in part, and again only when it is about other ones. */
export function tellShortened(key: string, shortened: readonly ContextPart[]) {
  const parts = shortened.join();
  if (parts === toldBefore(key)) return;
  remember(key, parts);
  if (!parts) return;
  mfToast.warning('Some of what your bots know is too long', {
    description: shortenedNote(shortened),
  });
}
