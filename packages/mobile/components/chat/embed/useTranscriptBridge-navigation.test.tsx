import { router } from 'expo-router';
import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../../../store/chats';
import { useSessionCommandsStore } from '../../../store/session-commands';
import { useSessionConfigStore } from '../../../store/session-config';
import { chatState, openPushedChat, renderTranscriptPage } from './transcript-page.test-utils';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://daemon.example', token: 'fixture-token' }),
}));

it('pushes only a distinct destination from the acknowledged active chat', async () => {
  vi.mocked(router.push).mockClear();
  const page = renderTranscriptPage();
  const open = (chatId: string, targetChatId: string, kind = 'task') =>
    page.receive({ type: 'open-session', chatId, targetChatId, kind });
  await page.emit({ type: 'ready' });
  open('first', 'child');
  expect(router.push).not.toHaveBeenCalled();
  await page.emit({ type: 'result', requestId: '1', ok: true });
  open('wrong-source', 'child');
  open('first', 'first');
  expect(router.push).not.toHaveBeenCalled();
  open('first', 'child');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[chatId]', params: { chatId: 'child', kind: 'task' } });
  vi.mocked(router.push).mockClear();
  await page.change({ chatId: 'second' });
  open('first', 'child');
  open('second', 'child');
  expect(router.push).not.toHaveBeenCalled();
  await page.emit({ type: 'result', requestId: '2', ok: true });
  open('second', 'forked', 'fork');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[chatId]', params: { chatId: 'forked', kind: 'fork' } });
});

it('looks for a quoted session on every worker unless the one in use lists it', async () => {
  vi.mocked(router.push).mockClear();
  useChatsStore.setState({ chats: [{ id: 'listed' } as Chat] });
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.emit({ type: 'result', requestId: '1', ok: true });
  page.receive({ type: 'open-session', chatId: 'first', targetChatId: 'elsewhere', kind: 'place' });
  expect(openPushedChat).toHaveBeenCalledExactlyOnceWith('elsewhere');
  expect(router.push).not.toHaveBeenCalled();
  page.receive({ type: 'open-session', chatId: 'first', targetChatId: 'listed', kind: 'place' });
  expect(router.push).toHaveBeenCalledOnce();
  expect(openPushedChat).toHaveBeenCalledOnce();
});

it('keeps the parked chat current, so reopening it shows what another device changed meanwhile', async () => {
  const page = renderTranscriptPage();
  const running = (queueRows: object[]) =>
    chatState({ runState: 'running', hasMessages: true, queuedCount: queueRows.length, queueRows });
  const model = (currentValue: string) => [
    {
      type: 'select',
      configId: 'model',
      name: 'Model',
      currentValue,
      options: [{ value: currentValue, name: currentValue }],
    },
  ];
  await page.emit({ type: 'ready' });
  await act(async () => {
    page.receive(running([{ messageId: 'q1', content: 'Then the docs' }]));
    page.receive({ type: 'config', chatId: 'first', adapterId: 'claude', configOptions: model('sonnet') });
    page.receive({ type: 'result', requestId: '1', ok: true });
  });

  await page.change({ chatId: undefined });
  await act(async () => {
    page.receive(running([]));
    page.receive({ type: 'config', chatId: 'first', adapterId: 'claude', configOptions: model('opus') });
    page.receive({ type: 'commands', chatId: 'first', commands: [{ name: 'review', description: 'Review' }] });
    page.receive({ ...running([]), chatId: 'elsewhere' });
  });
  await page.change({ chatId: 'first' });

  expect(page.result.current.state).toMatchObject({ chatId: 'first', queuedCount: 0, queueRows: [] });
  expect(useSessionConfigStore.getState()).toMatchObject({ chatId: 'first', options: model('opus') });
  expect(useSessionCommandsStore.getState()).toMatchObject({ chatId: 'first', commands: [{ name: 'review' }] });
  expect(page.injectJavaScript).toHaveBeenCalledOnce();
});

it('leads a shared artifact’s link to the screen that says where it opens', async () => {
  vi.mocked(router.push).mockClear();
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.emit({ type: 'result', requestId: '1', ok: true });
  const link = 'mainframe://projects/garden/artifacts/plan';
  page.receive({ type: 'open-link', url: 'mainframe://invite#secret' });
  expect(router.push).not.toHaveBeenCalled();
  page.receive({ type: 'open-link', url: link });
  expect(router.push).toHaveBeenCalledWith({ pathname: '/artifact', params: { link } });
});
