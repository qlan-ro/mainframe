/**
 * Whose notes this device shows: Today, memory and a project's own notes. They stay on this device,
 * so an ended sign-in leaves them in place. Only a chosen sign-out puts them away.
 */
import { create } from 'zustand';

export const OWNER_KEY = 'mf:notes-owner';

function read(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export const useLastOwner = create<{ id: string | null }>(() => ({ id: read() }));

/** Takes over what another window wrote. */
export const reloadNotesOwner = () => useLastOwner.setState({ id: read() });

/** The account's own key for a note written signed out, or nothing for any other key. */
function accountKey(name: string, id: string): string | undefined {
  const signedOut =
    /^(mf:my-work:\w+:)null$/.exec(name) ?? /^(mf:(?:project-memory|local-knowledge):\[)null,/.exec(name);
  if (!signedOut) return;
  const start = signedOut[1]!;
  return start + JSON.stringify(id) + name.slice(start.length + 'null'.length);
}

const isEmpty = (value: string | null) => !value || value === '[]';

/** Moves what was written signed out, so no later account finds it. Notes the account already has stay as they are. */
function takeOver(id: string) {
  const names = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '');
  for (const name of names) {
    const mine = accountKey(name, id);
    if (!mine || !isEmpty(localStorage.getItem(mine))) continue;
    localStorage.setItem(mine, localStorage.getItem(name) ?? '');
    localStorage.removeItem(name);
  }
}

export function claimNotes(id: string) {
  try {
    takeOver(id);
    localStorage.setItem(OWNER_KEY, id);
  } catch (error) {
    console.warn('[cloud/notes-owner] could not hand this device’s notes to the account', error);
  }
  useLastOwner.setState({ id });
}

export function releaseNotes() {
  try {
    localStorage.removeItem(OWNER_KEY);
  } catch (error) {
    console.warn('[cloud/notes-owner] could not forget the account', error);
  }
  useLastOwner.setState({ id: null });
}
