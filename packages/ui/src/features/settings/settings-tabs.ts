import {
  AudioLines,
  CircleUserRound,
  SlidersHorizontal,
  Cpu,
  Keyboard,
  KeyRound,
  Bell,
  Globe,
  Info,
  MessageSquare,
  Plug,
} from 'lucide-react';
import type React from 'react';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';
import type { SettingsTab } from '../../store/settings';

interface SettingsTabInfo {
  id: SettingsTab;
  label: string;
  icon: React.ElementType;
  /** Everything on the page belongs to one worker. */
  perWorker?: boolean;
}

export const SETTINGS_TABS: SettingsTabInfo[] = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'account', label: 'Account and workers', icon: CircleUserRound },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'voice', label: 'Voice', icon: AudioLines },
  { id: 'providers', label: 'Providers', icon: Cpu, perWorker: true },
  { id: 'keybindings', label: 'Keybindings', icon: Keyboard },
  { id: 'notifications', label: 'Notifications', icon: Bell, perWorker: true },
  { id: 'remote-access', label: 'Remote Access', icon: Globe, perWorker: true },
  { id: 'external-clients', label: 'External Clients', icon: Plug, perWorker: true },
  { id: 'credentials', label: 'Credentials', icon: KeyRound, perWorker: true },
  { id: 'about', label: 'About', icon: Info },
];

export const MODE_OPTIONS: {
  id: NonNullable<ProviderConfig['defaultMode']>;
  label: string;
  description: string;
  danger?: boolean;
  caution?: boolean;
}[] = [
  { id: 'default', label: 'Interactive', description: 'Prompts for everything' },
  {
    id: 'acceptEdits',
    label: 'Auto-Accept Edits',
    description: 'Silently applies file edits, still prompts for bash',
  },
  {
    id: 'auto',
    label: 'Auto',
    description: 'Claude decides which actions need approval',
    caution: true,
  },
  {
    id: 'yolo',
    label: 'Unattended',
    description: 'Auto-approves everything — use in isolated environments only',
    danger: true,
  },
];
