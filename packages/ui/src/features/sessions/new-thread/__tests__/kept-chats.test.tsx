/** Which chats stay ready behind the open one, and what they may do there, over the real runtime. */
import { aui, facade, flush, mount, switchTo } from '../../runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, screen } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { makeFakeAcpClient } from '@/features/chat/controller/__tests__/acp-test-kit';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import * as chatsApi from '@/lib/api/chats';
import { useUiPrefs } from '@/store/ui-prefs';
import { chatControllerRegistry } from '../../runtime/chat-controller-registry';
import { KeptChats } from '../kept-chats/KeptChats';

const probe = { running: new Set<string>(), rendered: [] as string[] };

function View() {
  const id = useAuiState((s) => s.threadListItem?.id)!;
  const draft = useAuiState((s) => s.composer.text);
  const words = useAuiState((s) => JSON.stringify(s.thread.messages.map((message) => message.content)));
  const width = useUiPrefs((s) => s.transcriptWidth);
  const renders = useRef(probe.rendered);
  useEffect(() => void renders.current.push(id));
  useEffect(() => {
    probe.running.add(id);
    return () => void probe.running.delete(id);
  }, [id]);
  return (
    <section aria-label={id} data-words={words} data-draft={draft} data-width={width}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger>Menu of {id}</DropdownMenuTrigger>
        <DropdownMenuContent>Open menu</DropdownMenuContent>
      </DropdownMenu>
      <ChatThread />
    </section>
  );
}

function Column() {
  const open = useAuiState((s) => s.threads.mainThreadId);
  return (
    <KeptChats open={open}>
      <View />
    </KeptChats>
  );
}

const frames = (state: string) =>
  [...document.querySelectorAll(`[data-kept-chat="${state}"] section[aria-label]`)].map((el) => el.ariaLabel);
const view = (id: string) => document.querySelector(`section[aria-label="${id}"]`);
const composer = () => screen.getByTestId<HTMLTextAreaElement>('chat-composer-input');
const listed = (...ids: string[]) =>
  vi
    .mocked(chatsApi.listChats)
    .mockResolvedValue(ids.map((id) => ({ id, projectId: 'p1', title: id, status: 'active' }) as unknown as Chat));

async function visit(...ids: string[]) {
  for (const id of ids) await switchTo(id);
}

const nativeFocus = HTMLElement.prototype.focus;

beforeEach(async () => {
  // jsdom focuses an inert field; browsers do not.
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
    if (!this.closest('[inert]')) nativeFocus.call(this, options);
  });
  useUiPrefs.setState({ transcriptScroller: 'plain' });
  probe.running.clear();
  probe.rendered.length = 0;
  listed('a', 'b', 'c', 'd');
  mount(<Column />);
  await flush();
});

it('keeps the last two chats behind the open one, and gives each back as it was', async () => {
  await visit('a', 'b');
  const kept = view('a');
  expect(kept).not.toBeNull();
  await visit('c');
  expect(frames('hidden').sort()).toEqual(['a', 'b']);
  await visit('a');
  expect(view('a')).toBe(kept);
  await visit('d');
  expect(frames('open')).toEqual(['d']);
  expect(frames('hidden').sort()).toEqual(['a', 'c']);
});

it('stops a hidden chat: no effects, no renders, no message box', async () => {
  await visit('a', 'b');
  expect([...probe.running]).toEqual(['b']);
  probe.rendered.length = 0;
  act(() => useUiPrefs.setState({ transcriptWidth: 901 }));
  await flush();
  expect(new Set(probe.rendered)).toEqual(new Set(['b']));
  expect(view('a')!.querySelector('[data-testid="chat-thread-footer"]')).toBeNull();
  await visit('a');
  expect([...probe.running]).toEqual(['a']);
  expect(view('a')).toHaveAttribute('data-width', '901');
});

it('draws nothing of a reply that streams into a hidden chat, and shows all of it on return', async () => {
  const daemon = makeFakeAcpClient();
  facade.current = Object.assign(daemon, { commands: undefined, config: undefined });
  const say = (text: string) =>
    act(async () =>
      daemon.emitUpdate('a', {
        sessionUpdate: 'agent_message_chunk',
        messageId: 'm1',
        content: { type: 'text', text },
      }),
    );
  await visit('a');
  await say('one ');
  await flush();
  expect(view('a')!.getAttribute('data-words')).toContain('one ');
  // A workspace tab with the same chat keeps its stream open.
  const release = chatControllerRegistry.get('a')!.holdActive();
  await visit('b');
  probe.rendered.length = 0;
  for (const word of ['two ', 'three ', 'four']) await say(word);
  await flush();
  expect(probe.rendered).not.toContain('a');
  await visit('a');
  expect(view('a')!.getAttribute('data-words')).toContain('one two three four');
  release();
});

it('keeps what was typed in each chat', async () => {
  await visit('a');
  fireEvent.change(composer(), { target: { value: 'for a' } });
  await visit('b');
  expect(composer()).toHaveValue('');
  fireEvent.change(composer(), { target: { value: 'for b' } });
  await visit('a');
  expect(composer()).toHaveValue('for a');
  expect(aui().composer.getState().text).toBe('for a');
  await visit('b');
  expect(composer()).toHaveValue('for b');
});

it('takes the keyboard to the next chat only from the message box', async () => {
  await visit('a');
  act(() => composer().focus());
  await visit('b');
  expect(composer()).toHaveFocus();
  expect(view('b')).toContainElement(composer());

  const elsewhere = document.body.appendChild(document.createElement('button'));
  act(() => elsewhere.focus());
  await visit('a');
  expect(elsewhere).toHaveFocus();
  act(() => elsewhere.blur());
  await visit('b');
  expect(document.body).toHaveFocus();
  elsewhere.remove();
});

it('takes the keyboard from anything else in a chat that leaves', async () => {
  await visit('a');
  act(() => screen.getByRole('button', { name: 'Menu of a' }).focus());
  await visit('b');
  expect(document.body).toHaveFocus();
});

it('keeps no chat drawn by the virtualized list', async () => {
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
  await visit('a', 'b');
  expect(view('a')).toBeNull();
});

it('lets go of a chat left with a menu open', async () => {
  await visit('a');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Menu of a' }), { key: 'Enter' });
  expect(screen.getByRole('menu')).toBeInTheDocument();
  await visit('b');
  expect(view('a')).toBeNull();
  await visit('a');
  expect(screen.queryByRole('menu')).toBeNull();
});

it.each<[string, () => unknown]>([
  ['archived', () => aui().threads.item({ id: 'a' }).archive()],
  ['deleted', () => aui().threads.item({ id: 'a' }).delete()],
  ['released by the daemon', () => chatControllerRegistry.dispose('a')],
  ['on a worker the app leaves', () => chatControllerRegistry.disposeAll()],
])('drops a hidden chat that is %s', async (_, leave) => {
  await visit('a', 'b');
  expect(view('a')).not.toBeNull();
  await act(async () => void (await leave()));
  await flush();
  expect(view('a')).toBeNull();
  expect(frames('open')).toEqual(['b']);
});
