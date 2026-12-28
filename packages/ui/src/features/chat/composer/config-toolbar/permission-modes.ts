/**
 * The execution modes, their spelling and tone, icon and tone, for every place that names
 * or offers them.
 */
import { Bot, Hand, Pencil, Zap, type LucideIcon } from 'lucide-react';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';

export type ModeTone = 'caution' | 'warning' | undefined;

export interface PermissionMode {
  id: ExecutionMode;
  label: string;
  description: string;
  Icon: LucideIcon;
  tone?: ModeTone;
}

/** Least to most permissive. */
export const PERMISSION_MODES: readonly PermissionMode[] = [
  { id: 'default', label: 'Interactive', description: 'Approve every action', Icon: Hand },
  { id: 'acceptEdits', label: 'Auto-Edits', description: 'Edits applied, commands ask', Icon: Pencil },
  { id: 'auto', label: 'Auto', description: 'The agent decides what needs approval', Icon: Bot, tone: 'caution' },
  {
    id: 'yolo',
    label: 'Unattended',
    description: 'Edits, runs commands and goes online. Never asks',
    Icon: Zap,
    tone: 'warning',
  },
];

export function permissionLabel(mode: ExecutionMode): string {
  return PERMISSION_MODES.find((m) => m.id === mode)?.label ?? mode;
}

/** ⇧⇥ toggles Interactive and Auto-Edits, and steps down from the freer modes (C12). */
export function cyclePermission(mode: ExecutionMode): ExecutionMode {
  return mode === 'default' ? 'acceptEdits' : 'default';
}
