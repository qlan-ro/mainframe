import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { describe, it, expect } from 'vitest';
import { isProviderCliStatus, tailLines, updatesNote } from '../cli-update-format';

function status(overrides: Partial<ProviderCliStatus> = {}): ProviderCliStatus {
  return {
    adapterId: 'claude',
    installedVersion: '2.1.0',
    latestVersion: '2.2.0',
    updateAvailable: true,
    installMethod: 'npm',
    updateCommand: 'npm i -g @anthropic-ai/claude-code',
    canUpdate: true,
    checkFailed: false,
    ...overrides,
  };
}

describe('updatesNote', () => {
  const now = 1_800_000_000_000;
  const current = status({ updateAvailable: false, latestVersion: '2.1.0', checkedAt: now - 4 * 3_600_000 });
  const codex = { ...current, adapterId: 'codex' };
  it.each([
    ['one is checked again', [current], true, 'It was up to date 4 hours ago. Checking again…'],
    ['two are checked again', [current, codex], true, 'Both were up to date 4 hours ago. Checking again…'],
    ['two are current', [current, codex], false, 'Both are up to date.'],
    ['a check failed', [current, { ...codex, checkFailed: true }], false, 'Couldn’t check for updates.'],
    [
      'nothing was ever checked',
      [status({ updateAvailable: false, latestVersion: undefined })],
      true,
      'Checking for updates…',
    ],
  ])('when %s', (_, statuses, checking, note) => {
    expect(updatesNote(statuses, checking, now)).toBe(note);
  });
});

describe('tailLines', () => {
  it('keeps the last non-empty lines', () => {
    expect(tailLines('a\n\nb\nc\nd\n', 2)).toBe('c\nd');
  });
});

describe('isProviderCliStatus', () => {
  it('accepts a status and rejects other payloads', () => {
    expect(isProviderCliStatus(status())).toBe(true);
    expect(isProviderCliStatus({ success: true })).toBe(false);
    expect(isProviderCliStatus(undefined)).toBe(false);
  });
});
