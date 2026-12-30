import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Chat, ProviderQuota } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ continueChat: vi.fn(), waitForMe: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => api);

import { useAdaptersStore } from '../../../store/adapters';
import { useQuotaStore } from '../../../store/quota';
import { StoppedStrip } from '../StoppedStrip';

const resetsAt = Date.now() + 3_600_000;
const chat = (over: Partial<Chat> = {}) =>
  ({ id: 'c1', adapterId: 'claude', stoppedBy: { by: 'limit', resetsAt, waitsForYou: false }, ...over }) as Chat;

it('says when it continues, and offers to wait or to use an agent with room', async () => {
  api.waitForMe.mockResolvedValue(undefined);
  api.continueChat.mockResolvedValue(undefined);
  useAdaptersStore.setState({ adapters: [{ id: 'codex', name: 'Codex', installed: true }] });
  const session = { kind: 'session', usedPercent: 18, resetsAt } as ProviderQuota['session'];
  useQuotaStore.setState({ byId: { codex: { status: 'ok', session, modelWindows: [], observedAt: Date.now() } } });

  render(<StoppedStrip chat={chat()} />);
  expect(screen.getByTestId('chat-stopped-strip').textContent).toMatch(/Limit reached\. Continues at \d/);
  fireEvent.click(screen.getByTestId('chat-limit-wait'));
  await waitFor(() => expect(api.waitForMe).toHaveBeenCalledWith('c1', true));
  await waitFor(() => expect(screen.getByTestId('chat-limit-switch')).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByTestId('chat-limit-switch'));
  await waitFor(() => expect(api.continueChat).toHaveBeenCalledWith('c1', 'codex'));

  cleanup();
  render(<StoppedStrip chat={chat({ stoppedBy: undefined })} />);
  expect(screen.queryByTestId('chat-stopped-strip')).toBeNull();
});

it('says that a restart or a sign-out cut the chat off, and continues it on request', async () => {
  api.continueChat.mockReset().mockResolvedValue(undefined);
  render(<StoppedStrip chat={chat({ stoppedBy: { by: 'restart', at: Date.now() - 60_000 } })} />);
  expect(screen.getByTestId('chat-stopped-strip').textContent).toMatch(/Cut off by a restart at \d/);
  expect(screen.queryByTestId('chat-limit-switch')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-stopped-continue'));
  await waitFor(() => expect(api.continueChat).toHaveBeenCalledWith('c1'));

  cleanup();
  render(<StoppedStrip chat={chat({ stoppedBy: { by: 'signedOut' } })} />);
  expect(screen.getByTestId('chat-stopped-strip').textContent).toContain('Sign in to Claude on');
  expect(screen.getByTestId('chat-stopped-continue')).toBeTruthy();
});
