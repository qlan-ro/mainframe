import { act } from '@testing-library/react';
import { Linking } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';
import { useSessionConfigStore } from '../../../store/session-config';
import { chatState, renderTranscriptPage } from './transcript-page.test-utils';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://daemon.example', token: 'fixture-token' }),
}));

const openURL = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
const link = { type: 'open-link', url: 'https://docs.example/page?from=preview' };
beforeEach(() => openURL.mockClear());

async function openPage() {
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.ack('init');
  await page.emit(chatState({ hasMessages: true }));
  expect(page.result.current.state).toMatchObject({ chatId: 'first', load: 'ready' });
  return page;
}

it('opens a link for the transcript page, and not for a frame inside it', async () => {
  const page = await openPage();
  page.receiveFromFrame(link);
  page.receiveFromFrame({ ...link, secret: 'guess' });
  page.receiveFromFrame({ ...link, secret: null });
  expect(openURL).not.toHaveBeenCalled();
  page.receive(link);
  expect(openURL).toHaveBeenCalledExactlyOnceWith(link.url);
});

it.each([
  ['an outdated page', { ...chatState(), hasMessages: undefined }],
  ['a failed chat', chatState({ load: 'error' })],
  ['another queue', chatState({ hasMessages: true, queuedCount: 1, queueRows: [{ messageId: 'q', content: 'x' }] })],
])('ignores a frame that reports %s', async (_, event) => {
  const page = await openPage();
  const { state } = page.result.current;
  await act(async () => void page.receiveFromFrame(event));
  expect(page.result.current).toMatchObject({ state, failure: null });
});

it('does not take a frame’s word for the result of a command', async () => {
  const page = await openPage();
  const sent = page.request({ type: 'stop' });
  await act(async () => void page.receiveFromFrame({ type: 'result', requestId: '2', ok: true }));
  expect(sent.settled.value).toBeUndefined();
  await page.ack('stop');
  expect(sent.settled.value).toBe(true);
});

it('keeps the chat’s settings when a frame says the page started again', async () => {
  const page = await openPage();
  const options = [{ type: 'boolean', configId: 'fast', name: 'Fast', currentValue: true }];
  await page.emit({ type: 'config', chatId: 'first', adapterId: 'claude', configOptions: options });
  await act(async () => void page.receiveFromFrame({ type: 'ready' }));
  expect(useSessionConfigStore.getState()).toMatchObject({ chatId: 'first', options });
});
