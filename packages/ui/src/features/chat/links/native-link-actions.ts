import { createContext } from 'react';

export type LinkAction = { label: string } & ({ copy: string } | { run: () => void });

/** Shows a link's address or path and its actions in the phone's own sheet; null where links have a menu. */
export const NativeLinkActions = createContext<((title: string, actions: LinkAction[]) => void) | null>(null);

export const fileActions = (absolute: string, relative: string, open: () => void): LinkAction[] => [
  { label: 'Open file', run: open },
  { label: 'Copy absolute path', copy: absolute },
  { label: 'Copy relative path', copy: relative },
];
