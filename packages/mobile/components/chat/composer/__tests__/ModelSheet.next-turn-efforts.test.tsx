import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chat, mockedSetChatOption } from './composer-config-rig';
import { render, fireEvent, act } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Check: Icon, Lock: Icon, ChevronRight: Icon };
});

import { getCliDefaults } from '../../../../lib/api';
import { useChatsStore } from '../../../../store/chats';
import { useAdaptersStore, type ComposerAdapter } from '../../../../store/adapters';
import { useProviderSettingsStore } from '../../../../store/provider-settings';
import { ModelSheetBody } from '../ModelSheet';
import { useComposerConfig } from '../useComposerConfig';

function Sheet() {
  return <ModelSheetBody config={useComposerConfig('chat-1')} onNavigate={vi.fn()} />;
}

const offered = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-testid*="-effort-"]')].map((pill) => pill.textContent);

const small = { id: 'small', label: 'Small', supportedEfforts: ['low', 'medium'], defaultEffort: 'medium' };
const big = { id: 'big', label: 'Big', supportedEfforts: ['low', 'xhigh'], defaultEffort: 'low' };

function catalog(adapterId: string, models: object[]) {
  useAdaptersStore.setState({ adapters: [{ id: adapterId, name: adapterId, models }] as unknown as ComposerAdapter[] });
}

describe('the effort options of a live chat after "Use the provider’s setting"', () => {
  beforeEach(() => {
    vi.mocked(getCliDefaults).mockReset();
    useProviderSettingsStore.setState({ settings: {} });
  });

  it('follow a concrete model the catalog lists under an alias', async () => {
    catalog('claude', [
      { ...big, id: 'default', label: 'Default', resolvedModel: 'claude-fable-5-1' },
      { ...big, id: 'fable', label: 'Fable', resolvedModel: 'claude-fable-5-1' },
      { ...small, id: 'sonnet', label: 'Sonnet', resolvedModel: 'claude-sonnet-5-5' },
    ]);
    vi.mocked(getCliDefaults).mockResolvedValue({ model: 'claude-fable-5-1', effort: 'low' });
    useChatsStore.setState({ chats: [{ ...chat, model: 'default', sessionEffort: 'low' }] });
    const { container } = render(<Sheet />);
    await act(async () => {});
    expect(offered(container)).toEqual(['Low', 'Extra-high']);
  });

  it.each([
    ['claude', 'the response'],
    ['codex', 'the response'],
    ['claude', 'the broadcast'],
  ])(
    'follow the model a %s session switched to when the defaults read beat the acknowledgement (%s first)',
    async (adapterId, first) => {
      catalog(adapterId, [{ ...small, id: 'default', label: 'Use Claude Code’s setting' }, small, big]);
      const live: Chat = { ...chat, adapterId, model: 'small', sessionEffort: 'low', processState: 'idle' };
      useChatsStore.setState({ chats: [live] });
      let accept!: () => void;
      mockedSetChatOption.mockReturnValueOnce(new Promise((resolve) => (accept = () => resolve([]))));
      vi.mocked(getCliDefaults).mockResolvedValue({ model: 'small', effort: 'low' });
      const { container, getByTestId } = render(<Sheet />);

      fireEvent.click(getByTestId('model-sheet-model-default'));
      await act(async () => {});
      vi.mocked(getCliDefaults).mockResolvedValue({ model: 'big', effort: 'low' });
      const broadcast = () => useChatsStore.getState().applyChatSnapshot({ ...live, model: 'default' });
      const steps = first === 'the response' ? [accept, broadcast] : [broadcast, accept];
      for (const step of steps) await act(async () => step());

      expect(offered(container)).toEqual(['Low', 'Extra-high']);
    },
  );
});
