/** A comment in the draft follows its code while the message is written, with Review closed. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { composeMessage } from '../../draft-content/compose-message';
import { draftItemsOf, useDraftContent } from '../../draft-content/draft-content-store';
import { ComposerAttachments } from '../ComposerAttachmentStrip';
// Loaded on demand: a first load under a busy runner takes longer than the wait below.
import '@/features/review/locate-note';

const { state, disk, renders } = vi.hoisted(() => ({
  state: { composer: { text: '' }, threadListItem: { id: 'chat', remoteId: 'chat' } },
  disk: { 'a.ts': '' } as Record<string, string>,
  renders: new Set<() => void>(),
}));
vi.mock('@assistant-ui/react', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (render: () => void) => {
    renders.add(render);
    return () => renders.delete(render);
  };
  return {
    useAui: () => ({}),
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
vi.mock('@/lib/api/git', () => ({
  getWorkingDiff: async (_port: number, _project: string, path: string) => ({ original: '', modified: disk[path] }),
}));

const strip = () => (
  <DaemonPortProvider port={1}>
    <TooltipProvider>
      <ComposerAttachments />
    </TooltipProvider>
  </DaemonPortProvider>
);
const message = () => composeMessage(state.composer.text, draftItemsOf('chat')).body;

beforeEach(() => {
  state.composer.text = '';
  disk['a.ts'] = 'one\ntwo';
  const lines = { startLine: 2, endLine: 2 };
  const anchor = { source: disk['a.ts'], ...lines };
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
