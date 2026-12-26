import {
  AudioLines,
  CircleUserRound,
  SlidersHorizontal,
  Cpu,
  Keyboard,
  KeyRound,
  Bell,
  Globe,
  Archive,
  MessageSquare,
  MousePointerClick,
} from 'lucide-react';
import type React from 'react';
import type { SettingsTab } from '../../store/settings';

interface SettingsTabInfo {
  id: SettingsTab;
  label: string;
  icon: React.ElementType;
  /** Everything on the page belongs to one worker. */
  perWorker?: boolean;
}

/** These pages show values the active worker has to send first. */
export const needsWorkerValues = (id: SettingsTab) =>
  id === 'history' || id === 'notifications' || id === 'providers' || id === 'computer-use';

export const SETTINGS_TABS: SettingsTabInfo[] = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'account', label: 'Account and workers', icon: CircleUserRound },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'voice', label: 'Voice', icon: AudioLines },
  { id: 'providers', label: 'Providers', icon: Cpu, perWorker: true },
  { id: 'keybindings', label: 'Keybindings', icon: Keyboard },
  { id: 'notifications', label: 'Notifications', icon: Bell, perWorker: true },
  { id: 'remote-access', label: 'Connections', icon: Globe, perWorker: true },
  { id: 'history', label: 'Worktrees and history', icon: Archive, perWorker: true },
  { id: 'computer-use', label: 'Computer Use', icon: MousePointerClick, perWorker: true },
  { id: 'credentials', label: 'Credentials', icon: KeyRound, perWorker: true },
];
