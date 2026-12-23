import { chatState, image, renderTranscriptPage } from './transcript-page.test-utils';
import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { composerDraftKey, updateDraft, useComposerDrafts } from '../../../store/composer-drafts';
import { useServersStore } from '../../../store/servers';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://daemon.example', token: 'fixture-token' }),
}));

const key = composerDraftKey('north', 'first');
const draft = () => useComposerDrafts.getState().drafts[key];

beforeEach(() => {
  useServersStore.setState({
    servers: ['north', 'south'].map((id) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 1 })),
    activeId: 'north',
  });
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
});

/** A page whose transcript shows one failed send, which the composer has let go of. */
async function pageWithFailedSend() {
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await page.ack('init');
  const send = page.request({ type: 'send', text: 'Check the rain plan', images: [image] });
  await page.emit(chatState({ pendingSends: ['local_1'] }));
  await page.ack('send', { ok: false, code: 'send_failed', failedId: 'local_1' });
  expect(await send).toBe(true);
  expect(draft()).toBeUndefined();
  return page;
}

it.each([
  {
    name: 'its page reloads',
    lose: (page: Awaited<ReturnType<typeof pageWithFailedSend>>) => page.change({ generation: 'next' }),
  },
  {
    name: 'the phone switches to another worker',
    lose: async (page: Awaited<ReturnType<typeof pageWithFailedSend>>) => {
      useServersStore.setState({ activeId: 'south' });
      await page.change({ generation: 'south' });
    },
  },
])('puts a failed message and its photo back in the composer when $name', async ({ lose }) => {
  const page = await pageWithFailedSend();
  updateDraft(key, () => ({ text: 'Written since', images: [] }));
  await lose(page);
  expect(draft()).toMatchObject({ text: 'Check the rain plan\n\nWritten since', images: [image] });
  await page.change({ generation: 'again' });
  expect(draft()?.text).toBe('Check the rain plan\n\nWritten since');
});

it('forgets a failed message once a retry of it is through, not while it is out', async () => {
  const page = await pageWithFailedSend();
  await page.emit(chatState({ runState: 'running', pendingSends: ['local_1'] }));
  await page.emit(chatState({ chatId: 'second', pendingSends: [] }));
  expect(Object.keys(useComposerDrafts.getState().failedSends)).toEqual(['local_1']);
  await page.emit(chatState({ hasMessages: true, pendingSends: [] }));
  await page.change({ generation: 'next' });
  expect(draft()).toBeUndefined();
});

it('has the text of a failed message in the composer after the app restarts', async () => {
  await pageWithFailedSend();
  const { storage, name } = useComposerDrafts.persist.getOptions();
  const saved = await storage!.getItem(name!);
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  await storage!.setItem(name!, saved!);
  await act(async () => useComposerDrafts.persist.rehydrate());
  expect(draft()).toEqual({ text: 'Check the rain plan', images: [] });
});
