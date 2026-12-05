import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

vi.mock('../../../../lib/tool-images', () => ({ loadToolImage: vi.fn(), peekToolImage: vi.fn() }));
vi.mock('../SchedulePill', () => ({ SchedulePill: () => null }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Terminal: Icon, Check: Icon, Copy: Icon, Plug: Icon, Wrench: Icon, Search: Icon };
});
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({ testID, children }: { testID?: string; children?: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});
vi.mock('../../../../lib/api', () => ({ getToolResultContent: vi.fn() }));

import { getToolResultContent } from '../../../../lib/api';
import { useToolResultsStore } from '../../../../store/tool-results';
import { toolCallNode } from '../../../../lib/acp/project-tool-call';
import { textResult, toolCall } from '../../../../lib/acp/__tests__/projection-fixtures';
import { ToolCardRouter } from '..';
import { BashCard } from '../BashCard';
import { DefaultToolCard } from '../DefaultToolCard';
import { ToolResultChatProvider } from '../ToolResultExpand';

const fetchFull = vi.mocked(getToolResultContent);
const truncated = { content: 'preview line', isError: false, truncated: true, fullBytes: 40_960 };

function renderBash(result: unknown, chatId: string | null = 'chat_1') {
  return render(
    <ToolResultChatProvider value={chatId ?? undefined}>
      <BashCard toolCallId="toolu_1" args={{ command: 'cat big.log' }} result={result} />
    </ToolResultChatProvider>,
  );
}

beforeEach(() => {
  fetchFull.mockReset();
  useToolResultsStore.setState({ contents: {}, status: {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('Show full output', () => {
  it('keeps the wire id on the transcript and fetches full output with the native id', async () => {
    const content = [textResult('preview line', { '_mainframe.dev': { truncated: true, fullBytes: 40960 } })];
    const node = toolCallNode(toolCall('tool:toolu_1', { content }, { sourceToolCallId: 'toolu_1' }));
    expect(node.id).toBe('tool:toolu_1');
    fetchFull.mockResolvedValue('whole output');
    const card = render(
      <ToolResultChatProvider value="chat_1">
        <ToolCardRouter toolCall={node} />
      </ToolResultChatProvider>,
    );
    fireEvent.click(card.getByTestId('mf-tool-result-expand'));
    await waitFor(() => expect(card.getByText('whole output')).toBeTruthy());
    expect(fetchFull).toHaveBeenCalledWith('chat_1', 'toolu_1');
  });

  it('offers the full output, with its size, for a truncated result', () => {
    const { getByText, getByTestId } = renderBash(truncated);

    expect(getByText('preview line')).toBeTruthy();
    expect(getByTestId('mf-tool-result-expand')).toBeTruthy();
    expect(getByText('Show full output · 40 KB')).toBeTruthy();
  });

  it('replaces the preview with the fetched output and collapses back', async () => {
    fetchFull.mockResolvedValue('whole output');
    const { getByTestId, getByText, queryByText } = renderBash(truncated);

    fireEvent.click(getByTestId('mf-tool-result-expand'));

    await waitFor(() => expect(getByText('whole output')).toBeTruthy());
    expect(fetchFull).toHaveBeenCalledWith('chat_1', 'toolu_1');
    expect(queryByText('preview line')).toBeNull();

    fireEvent.click(getByTestId('mf-tool-result-collapse'));
    expect(getByText('preview line')).toBeTruthy();
  });

  it('says so when the daemon can no longer produce the full output', async () => {
    fetchFull.mockRejectedValue(new Error('HTTP 404'));
    const { getByTestId, getByText } = renderBash(truncated);

    fireEvent.click(getByTestId('mf-tool-result-expand'));

    await waitFor(() => expect(getByText('Full output no longer available')).toBeTruthy());
    expect(getByText('preview line')).toBeTruthy();
  });

  it('adds no control to a complete result', () => {
    const { queryByTestId } = renderBash({ content: 'all of it', isError: false });

    expect(queryByTestId('mf-tool-result-expand')).toBeNull();
  });

  it('adds no control when the card has no chat to fetch from', () => {
    const { queryByTestId, getByText } = renderBash(truncated, null);

    expect(getByText('preview line')).toBeTruthy();
    expect(queryByTestId('mf-tool-result-expand')).toBeNull();
  });

  it('works on the generic tool card too', async () => {
    fetchFull.mockResolvedValue('generic full');
    const { getByTestId, getByText } = render(
      <ToolResultChatProvider value="chat_1">
        <DefaultToolCard toolName="Foo" toolCallId="toolu_2" args={{}} result={truncated} />
      </ToolResultChatProvider>,
    );

    fireEvent.click(getByTestId('mf-tool-card-header'));
    fireEvent.click(getByTestId('mf-tool-result-expand'));

    await waitFor(() => expect(getByText('generic full')).toBeTruthy());
    expect(fetchFull).toHaveBeenCalledWith('chat_1', 'toolu_2');
  });
});
