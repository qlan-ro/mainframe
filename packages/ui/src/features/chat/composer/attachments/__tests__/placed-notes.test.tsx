/** A comment in the draft follows its code while the message is written, with Review closed. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { ApiRequestError } from '@/lib/api/http';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { composeMessage } from '../../draft-content/compose-message';
import { draftItemsOf, useDraftContent } from '../../draft-content/draft-content-store';
import { ComposerAttachments } from '../ComposerAttachmentStrip';
import { useSubmitComposition } from '../../segments/use-submit-composition';
// Loaded on demand: a first load under a busy runner takes longer than the wait below.
import '@/features/review/locate-note';

const { state, disk, renders, append, chat } = vi.hoisted(() => ({
  append: vi.fn(),
  chat: { runtime: undefined as unknown },
  state: { composer: { text: '' }, threadListItem: { id: 'chat', remoteId: 'chat' } },
  disk: { 'a.ts': '' } as Record<string, string | Error>,
  renders: new Set<() => void>(),
}));
vi.mock('@assistant-ui/react', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (render: () => void) => {
    renders.add(render);
    return () => renders.delete(render);
  };
  return {
    useAui: () => ({
      thread: { append },
      composer: { __internal_getRuntime: () => chat.runtime, reset: () => {} },
    }),
    useAuiState: (select: (s: unknown) => unknown) => useSyncExternalStore(subscribe, () => select(state)),
    ComposerPrimitive: { Attachments: () => null },
    AttachmentPrimitive: {},
  };
});
const type = (text: string) =>
  act(() => {
    state.composer.text = text;
    renders.forEach((render) => render());
  });
vi.mock('@/components/ui/assistant-ui/attachment', () => ({}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'project', chatId: 'chat' }),
}));
// What the daemon answers in a project without Git.
vi.mock('@/lib/api/git', () => ({ getWorkingDiff: async () => ({ original: '', modified: '' }) }));
vi.mock('@/lib/api/files', () => ({
  getFileForView: async (_port: number, _project: string, path: string) => {
    const content = disk[path];
    if (content instanceof Error) throw content;
    return { content, external: false };
  },
}));

let send = () => {};
function Send() {
  send = useSubmitComposition();
  return null;
}
const strip = () => (
  <DaemonPortProvider port={1}>
    <TooltipProvider>
      <Send />
      <ComposerAttachments />
    </TooltipProvider>
  </DaemonPortProvider>
);
const message = () => composeMessage(state.composer.text, draftItemsOf('chat')).body;

const sent = () => append.mock.calls.map(([{ content }]) => content[0].text);

beforeEach(() => {
  append.mockClear();
  chat.runtime = { getState: () => ({ ...state.composer, attachments: [] }) };
  state.composer.text = '';
  disk['a.ts'] = 'one\ntwo';
  const lines = { startLine: 2, endLine: 2 };
  const anchor = { source: 'one\ntwo', ...lines };
  useDraftContent.setState({ byThread: {} });
  useDraftContent
    .getState()
    .add('chat', [{ kind: 'code', filePath: 'a.ts', ...lines, lineContent: 'two', note: 'why', anchor }]);
});

it('says that the code has changed when somebody starts to type the message', async () => {
  render(strip());
  await act(async () => {});
  expect(message()).not.toContain('has changed');
  disk['a.ts'] = 'zero\none\n2';
  type('Look at this');
  await waitFor(() => expect(message()).toContain('This code has changed since the comment was written.'));
});

it('names the new line when the code has only moved, once the window is used again', async () => {
  render(strip());
  await act(async () => {});
  disk['a.ts'] = 'zero\none\ntwo';
  act(() => void window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(message()).toContain('line 3'));
  expect(message()).not.toContain('has changed');
});

const GONE = 'why\n\n(This code is no longer in the file.)';
it.each([
  ['a file without the code', 'one', GONE],
  ['a file that is gone', new ApiRequestError('File not found', [], 404), GONE],
  ['a file in a project without Git', 'one\ntwo', 'why'],
  ['a file that cannot be read', new ApiRequestError('Access denied', [], 403), 'why'],
  ['a file that is no longer text', '\uFFFD\uFFFD', 'why'],
])('says that the code is gone only when it is: %s', async (_name, content, comment) => {
  disk['a.ts'] = content;
  render(strip());
  await act(() => new Promise((done) => setTimeout(done)));
  expect(message().trim().endsWith(comment)).toBe(true);
});

it('looks at the file once more at Send', async () => {
  render(strip());
  type('Look at this');
  await act(async () => {});
  disk['a.ts'] = 'zero\none\ntwo';
  send();
  await waitFor(() => expect(sent()).toEqual([expect.stringContaining('line 3')]));
});

it('sends nothing into the chat somebody opened while the file was read', async () => {
  render(strip());
  await act(async () => {});
  send();
  chat.runtime = { getState: () => ({ text: 'another draft', attachments: [] }) };
  await act(() => new Promise((done) => setTimeout(done)));
  expect(sent()).toEqual([]);
  expect(draftItemsOf('chat')).toHaveLength(1);
});
