import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => ({ Layers: () => null }));
vi.mock('../../../ui/provider-logo', () => ({ ProviderLogo: () => null }));

import { ProviderSwitchPill } from '../ProviderSwitchPill';
import { CompactionPill } from '../CompactionPill';
import type { ProviderSwitchDetails } from '../../../../lib/chat-segments';

const marker: ProviderSwitchDetails = {
  segmentId: 'seg_2',
  kind: 'provider_switch',
  fromAdapterName: 'Claude',
  toAdapterId: 'codex',
  toAdapterName: 'Codex',
  toModel: null,
  resumed: false,
  previous: { turnCount: 2, totalTokensInput: 10 },
  handoff: null,
};

const LABEL = 'Switched to Codex · context hands off with your next message';

function inset(pill: HTMLElement): string {
  return (pill.parentElement as HTMLElement).className;
}

describe('provider switch divider', () => {
  it('is inset from the screen edges by the same amount as the compaction pill', () => {
    const { unmount } = render(<CompactionPill />);
    const compactionInset = inset(screen.getByTestId('mf-pill'));
    unmount();

    render(<ProviderSwitchPill marker={marker} />);

    expect(compactionInset).toContain('px-4');
    expect(inset(screen.getByTestId('mf-pill'))).toBe(compactionInset);
  });

  it('lets its long label shrink and wrap inside the inset instead of running past the screen edge', () => {
    render(<ProviderSwitchPill marker={marker} />);

    const label = screen.getByText(LABEL) as HTMLElement;
    expect(label.style.flexShrink).toBe('1');
  });
});
