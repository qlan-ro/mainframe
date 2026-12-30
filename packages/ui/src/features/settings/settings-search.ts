import { createContext, useContext } from 'react';
import type { SettingsTab } from '@/store/settings';

export const SearchRows = createContext<{ query: string; page: string; group?: string } | null>(null);

const aliases: Record<string, string> = {
  'Show the agent’s steps': 'finished work',
  'Enter while running': 'queue steer',
  'Mentions and commands as chips': 'previews',
  'Show files in the chat': 'previews',
  'New chat scrolling': 'previews',
  'Ask with choices': 'system prompt',
  'Pair a device': 'phone QR code generate pairing code temporary address',
  'Keep this Mac awake': 'sleep',
  'Model and effort': 'fast adaptive thinking ultracode',
  Mode: 'appearance theme',
  Channel: 'updates version prerelease',
  'UI size': 'appearance',
  'Chat text': 'appearance font',
  'Sidebar material': 'appearance',
  'Tool request': 'permission',
  Provider: 'default new sessions',
  Permissions: 'new sessions',
  'Start in Plan Mode': 'new sessions',
};

export const topics = {
  account:
    'Mainframe Cloud sign in sign out everywhere personal workers server add worker SSH private bots default worker personal assistant trusted devices',
  providers:
    'program path version update install sign in ask with choices system prompt model and effort fast adaptive thinking ultracode more models from CLIProxyAPI background model personality friendly pragmatic reasoning summary auto concise detailed none use Claude Code’s setting Codex’s',
  credentials:
    'saved credentials add passwords tokens keys sites access grants requests storage keychain for automations',
  'remote-access':
    'connection let paired devices connect remote access devices phone pair a device generate pairing code paired tunnel use your own temporary address connector token Cloudflare keep this Mac awake sleep QR code active port tunnels',
  'computer-use': 'let agents use apps on this Mac that Mac always allowed apps screenshots control helper model',
} satisfies Partial<Record<SettingsTab, string>>;

const normalize = (text: string) => text.toLowerCase().replace(/['’]/g, '');

export function matches(query: string, ...words: (string | undefined)[]) {
  const value = normalize(words.join(' '));
  return normalize(query)
    .split(/\s+/)
    .every((term) => value.includes(term));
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
