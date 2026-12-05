import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import React from 'react';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    FlatList: ({ data, renderItem }: { data: unknown[]; renderItem: (info: { item: unknown }) => React.ReactNode }) => (
      <div>
        {data.map((item, i) => (
          <div key={i}>{renderItem({ item })}</div>
        ))}
      </div>
    ),
  };
});
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../../lib/api', () => ({ getToolResultContent: vi.fn() }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../UserTurn', () => ({ UserTurn: () => null }));
vi.mock('../AssistantMessage', () => ({ AssistantMessage: () => null }));
vi.mock('../tools/SkillLoadedCard', () => ({ SkillLoadedCard: () => null }));
vi.mock('../../ui/provider-logo', () => ({ ProviderLogo: () => null }));
vi.mock('lucide-react-native', () => {
  const Icon = () => React.createElement('span');
  return { Layers: Icon };
});

vi.mock('../compact/CompactAssistantMessage', () => ({ CompactAssistantMessage: () => null }));

import { MessageList } from '../MessageList';

const FALLBACK = 'Switched to Codex · context hands off with your next message';

const divider: DisplayMessage = {
  id: 'dmsg_div',
  chatId: 'c1',
  type: 'system',
  content: [{ type: 'text', text: FALLBACK }],
  timestamp: '2026-01-01T00:00:00.000Z',
  metadata: {
    providerSwitch: {
      segmentId: 'seg_2',
      kind: 'provider_switch',
      fromAdapterName: 'Claude',
      toAdapterId: 'codex',
      toAdapterName: 'Codex',
      toModel: null,
      resumed: false,
      previous: { turnCount: 2, totalTokensInput: 10 },
      handoff: null,
    },
  },
};

it('renders a provider switch as one divider, not the divider plus the daemon fallback label', () => {
  render(<MessageList messages={[divider]} />);

  expect(screen.getByTestId('provider-switch-seg_2')).toBeTruthy();
  expect(screen.getAllByText(FALLBACK)).toHaveLength(1);
});

it('still renders a plain system message as text', () => {
  const plain: DisplayMessage = {
    ...divider,
    id: 'sys',
    metadata: undefined,
    content: [{ type: 'text', text: 'Heads up' }],
  };

  render(<MessageList messages={[plain]} />);

  expect(screen.getByText('Heads up')).toBeTruthy();
  expect(screen.queryByTestId('provider-switch-seg_2')).toBeNull();
});
