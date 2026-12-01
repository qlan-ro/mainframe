import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ContextBreakdown } from '@qlan-ro/mainframe-types';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { publishCommands } from '../../../commands/command-registry';
// What the daemon serves for a `get_context_usage` response recorded from
// Claude Code 2.1.318 after one turn (the adapter test pins the two together).
import recorded from '../__fixtures__/context-breakdown-claude.json';

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ thread: { append: vi.fn() } }),
  useAuiState: () => false,
}));

let mockPercent: number | null = null;
vi.mock('@/features/session-panel/use-context-percent', () => ({
  useContextPercent: () => mockPercent,
}));

let chatId = 'chat-1';
let mockUsage: { percentage: number; totalTokens: number; maxTokens: number } | undefined;
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { contextUsage: mockUsage, chatId, chatConfig: { id: chatId } } }),
}));

const getContextBreakdown = vi.fn<(port: number, chatId: string) => Promise<ContextBreakdown | null>>();
vi.mock('@/lib/api/context', () => ({
  getContextBreakdown: (port: number, id: string) => getContextBreakdown(port, id),
}));

import { ComposerContext } from '../ComposerContext';
import { resetContextBreakdownCache } from '../use-context-breakdown';

const breakdown = recorded as ContextBreakdown;
const ui = () => (
  <DaemonPortProvider port={31999}>
    <ComposerContext />
  </DaemonPortProvider>
);
const button = () => screen.getByTestId('composer-context-percent');

async function open() {
  await act(async () => button().focus());
}

/** Escape leaves focus on the button, so the card comes back by click. */
async function reopen() {
  await act(async () => fireEvent.click(button()));
}

function close() {
  fireEvent.keyDown(button(), { key: 'Escape' });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetContextBreakdownCache();
  publishCommands([]);
  chatId = 'chat-1';
  mockPercent = 4.4449;
  mockUsage = { percentage: 4.4449, totalTokens: 44_449, maxTokens: 1_000_000 };
  getContextBreakdown.mockResolvedValue(breakdown);
});

describe('ComposerContext breakdown', () => {
  it('fetches nothing until the card opens, then lists what fills the window', async () => {
    render(ui());
    expect(getContextBreakdown).not.toHaveBeenCalled();

    await open();

    expect(getContextBreakdown).toHaveBeenCalledExactlyOnceWith(31999, 'chat-1');
    const list = screen.getByRole('list', { name: 'Context breakdown' });
    const rows = within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent);
    expect(rows).toEqual([
      'System prompt2.7K0.3%',
      'System tools13.2K1.3%',
      'Custom agents3.2K0.3%',
      'Memory files1.6K0.2%',
      'Skills10K1.0%',
      'Messages13.8K1.4%',
      'Autocompact buffer33K3.3%',
      'Free space922.6K92.3%',
    ]);
    expect(screen.getByRole('dialog', { name: 'Context usage' })).toHaveTextContent('44.4K / 1M tokens');
    expect(screen.getByRole('progressbar', { name: 'Context used' })).toHaveAttribute('aria-valuenow', '4');
  });

  it('draws used slices from the left and the buffer at the right end, sized to the window', async () => {
    render(ui());
    await open();

    const slices = [...screen.getByTestId('composer-context-breakdown-bar').children] as HTMLElement[];
    expect(slices.map((s) => s.style.width)).toEqual([
      '0.2733%',
      '1.3225%',
      '0.3176%',
      '0.1592%',
      '0.9966%',
      '1.3757%',
      '',
      '3.3%',
    ]);
  });

  it('asks once a turn: reopening reuses the answer, a new turn asks again', async () => {
    const { rerender } = render(ui());
    await open();
    close();
    await reopen();
    expect(getContextBreakdown).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('list', { name: 'Context breakdown' })).toBeVisible();

    close();
    mockUsage = { percentage: 5, totalTokens: 50_000, maxTokens: 1_000_000 };
    rerender(ui());
    await reopen();
    expect(getContextBreakdown).toHaveBeenCalledTimes(2);
  });

  it('keeps the plain bar for an agent without a breakdown, and asks only once that turn', async () => {
    getContextBreakdown.mockResolvedValue(null);
    render(ui());
    await open();
    close();
    await reopen();

    expect(getContextBreakdown).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('list', { name: 'Context breakdown' })).toBeNull();
    expect(screen.getByRole('progressbar', { name: 'Context used' })).toHaveAttribute('aria-valuenow', '4');
  });

  it('never shows a breakdown measured at other totals than the ones on screen', async () => {
    getContextBreakdown.mockResolvedValue({ ...breakdown, totalTokens: 40_000 });
    render(ui());
    await open();

    expect(screen.queryByRole('list', { name: 'Context breakdown' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Context usage' })).toHaveTextContent('44.4K / 1M tokens');
  });

  it('asks nothing for a local draft', async () => {
    chatId = '__LOCALID_draft';
    mockUsage = undefined;
    mockPercent = 0;
    render(ui());
    await open();

    expect(getContextBreakdown).not.toHaveBeenCalled();
  });
});
