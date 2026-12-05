import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';
import { describe, it, expect } from 'vitest';
import { isProviderCliStatus, latestLabel, tailLines } from '../cli-update-format';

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

describe('latestLabel', () => {
  it('names the latest version when an update is available', () => {
    expect(latestLabel(status())).toBe('Latest 2.2.0');
  });

  it('reads up to date when a latest is known and nothing is pending', () => {
    expect(latestLabel(status({ updateAvailable: false, latestVersion: '2.1.0' }))).toBe('Up to date');
  });

  it('reads unknown when the latest could not be determined', () => {
    expect(latestLabel(status({ updateAvailable: false, latestVersion: undefined }))).toBe('Latest unknown');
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
