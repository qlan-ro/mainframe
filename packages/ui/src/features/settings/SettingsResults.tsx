import { useSettingsStore, type SettingsTab } from '@/store/settings';
import { SETTINGS_TABS } from './settings-tabs';
import { SettingsContent } from './SettingsContent';

const words: Record<SettingsTab, string> = {
  general:
    'appearance ui size compact normal large mode light dark theme system graphite sidebar material chat text updates channel version prerelease stable',
  account: 'cloud sign in sign out workers server private bots assistant',
  chat: 'enter while running queue steer finished work show agent steps turns history load links browser workspace previews mentions commands chips files images scrolling scroller',
  voice: 'openai key reading aloud speed',
  notifications:
    'push phone requests tool permission question plan approval task complete session error attention plugin delegated results worktree offers toast',
  history: 'directory folder idle compact free memory cleanup delete archived sessions',
  providers: 'claude codex antigravity model permission plan effort path program update install',
  credentials: 'keys sites access grants automation',
  'remote-access': 'connections devices phone pair tunnel address external clients keep awake',
  'computer-use': 'allowed apps screenshots',
  keybindings: 'keyboard shortcuts reset',
};

export function SettingsResults({ query, port }: { query: string; port: number }) {
  const open = useSettingsStore((s) => s.setActiveTab);
  const matches = SETTINGS_TABS.filter((t) => (t.label + ' ' + words[t.id]).toLowerCase().includes(query));
  if (!matches.length) return <p role="status">No settings found.</p>;
  return matches.map(({ id, label }) => (
    <section key={id} className="mb-6">
      <h2>
        <button
          type="button"
          className="text-title font-semibold hover:underline"
          data-testid={'settings-result-' + id}
          onClick={() => open(id)}
        >
          {label}
        </button>
      </h2>
      <SettingsContent activeTab={id} port={port} />
    </section>
  ));
}
