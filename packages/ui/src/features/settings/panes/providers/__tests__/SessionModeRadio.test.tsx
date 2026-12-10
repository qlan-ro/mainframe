import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { SessionModeRadio } from '../SessionModeRadio';

const config = {} as ProviderConfig;

function adapterWith(capabilities: Record<string, boolean>): AdapterInfo {
  return { id: 'claude', label: 'Claude', capabilities, models: [] } as unknown as AdapterInfo;
}

const withAuto = adapterWith({ planMode: true, autoMode: true });
const withoutAuto = adapterWith({ planMode: true, autoMode: false });
const capabilitiesOmitAuto = adapterWith({ planMode: true });

describe('SessionModeRadio', () => {
  it('offers Auto when the adapter advertises the capability', () => {
    render(<SessionModeRadio adapterId="claude" adapter={withAuto} config={config} onChange={vi.fn()} />);
    expect(screen.getByTestId('settings-claude-mode-option-auto')).toBeTruthy();
  });

  it('hides Auto when the adapter reports autoMode: false', () => {
    render(<SessionModeRadio adapterId="claude" adapter={withoutAuto} config={config} onChange={vi.fn()} />);
    expect(screen.queryByTestId('settings-claude-mode-option-auto')).toBeNull();
  });

  it('hides Auto when the capabilities object omits the key entirely', () => {
    render(<SessionModeRadio adapterId="claude" adapter={capabilitiesOmitAuto} config={config} onChange={vi.fn()} />);
    expect(screen.queryByTestId('settings-claude-mode-option-auto')).toBeNull();
  });
});
