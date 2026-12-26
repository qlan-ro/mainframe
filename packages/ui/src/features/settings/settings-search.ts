import { createContext, useContext } from 'react';
import type { SettingsTab } from '@/store/settings';

export const SearchRows = createContext<{ query: string; page: string; group?: string } | null>(null);

const aliases: Record<string, string> = {
  'Show the agent’s steps': 'finished work',
  'Enter while running': 'queue steer',
  'Mentions and commands as chips': 'previews',
  'Show files in the chat': 'previews',
  'New chat scrolling': 'previews',
  Mode: 'appearance theme',
  Channel: 'updates version prerelease',
  'UI size': 'appearance',
  'Chat text': 'appearance font',
  'Sidebar material': 'appearance',
  'Tool request': 'permission',
  Permissions: 'new sessions',
  'Start in Plan Mode': 'new sessions',
};

const lists: Partial<Record<SettingsTab, string>> = {
  account: 'cloud sign in sign out workers server private bots assistant SSH',
  providers:
    'claude codex antigravity model effort path program update install sign in ask with choices system prompt default provider',
  credentials: 'keys sites access grants automation',
  'remote-access': 'remote access devices phone pair tunnel address external clients keep awake QR code',
  'computer-use': 'allowed apps screenshots control helper',
  keybindings: 'keyboard shortcuts reset',
};

const normalize = (text: string) => text.toLowerCase().replace(/['’]/g, '');

export function matches(query: string, ...words: (string | undefined)[]) {
  const value = normalize(words.join(' '));
  return normalize(query)
    .split(/\s+/)
    .every((term) => value.includes(term));
}

export function matchesList(id: SettingsTab, title: string, query: string) {
  return !!lists[id] && matches(query, title, lists[id]);
}

export function useRowMatch(label: string, description: unknown, keywords?: string) {
  const search = useContext(SearchRows);
  return (
    !search ||
    matches(
      search.query,
      search.page,
      search.group,
      label,
      typeof description === 'string' ? description : '',
      keywords,
      aliases[label],
    )
  );
}
