import { createContext } from 'react';
import type { SettingsTab } from '@/store/settings';

export const SearchRows = createContext<Set<string> | null>(null);

const rows: Partial<Record<SettingsTab, Record<string, string>>> = {
  chat: {
    'Show the agent’s steps': 'finished work running always click',
    'Mentions and commands as chips': 'previews backspace',
    'Show files in the chat': 'previews images HTML',
    'New chat scrolling': 'scroller previews',
    'Turns to load at a time': 'history',
    'Enter while running': 'queue steer',
    'Open links in': 'workspace browser',
  },
  general: {
    Mode: 'appearance theme system light dark',
    Channel: 'updates version stable prerelease pre-release',
    'UI size': 'appearance compact normal large',
    'Chat text': 'appearance font',
    'Sidebar material': 'appearance graphite solid',
  },
};

const topics: Partial<Record<SettingsTab, string>> = {
  account: 'cloud sign in sign out workers server private bots assistant SSH',
  voice: 'openai key reading aloud speed',
  notifications:
    'push phone requests tool permission question plan approval task complete session error attention plugin delegated results worktree offers toast',
  history: 'directory folder idle compact free memory cleanup clean up delete archived sessions retention',
  providers: 'claude codex antigravity model permission plan effort path program update install system prompt',
  credentials: 'keys sites access grants automation',
  'remote-access': 'remote access devices phone pair tunnel address external clients keep awake QR code',
  'computer-use': 'allowed apps screenshots',
  keybindings: 'keyboard shortcuts reset',
};

export function matchingRows(id: SettingsTab, title: string, query: string) {
  const terms = query.toLowerCase().replace(/['’]/g, '').split(/\s+/);
  const matches = (text: string) => {
    const value = text.toLowerCase().replace(/['’]/g, '');
    return terms.every((term) => value.includes(term));
  };
  if (matches(title + ' ' + (topics[id] ?? ''))) return null;
  const labels = Object.entries(rows[id] ?? {}).filter(([label, words]) => matches([title, label, words].join(' ')));
  return new Set(labels.map(([label]) => label));
}
