import { contentOf, flush, mount, openDraft, prompts, send, toast, type, SETUP } from './sessions-runtime-fixture';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  capture,
  comment,
  Controls,
  Editor,
  notePicture,
  Picture,
  Preview,
  preview,
  project,
  stubPictures,
} from './draft-workspace';
import { getDraftConfig, patchDraftConfig } from '../draft-config';
import { moveDraft } from '../../new-thread/move-draft';
import { usePendingNotesStore } from '@/features/editor/inline-comments/pending-notes-store';

import { nameWorkerDatabase } from '@/lib/daemon/worker-database';
import { acp, startDaemon, stopDaemon } from '@/features/chat/outbox/__tests__/every-send-kit';
import { readLocalKnowledge } from '@/features/projects/knowledge-command';
import { deferred } from '@/features/chat/controller/__tests__/acp-plane-kit';

vi.mock('@/lib/api/files', () => ({ getFileForView: async () => ({ content: 'hello' }) }));
beforeEach(() => project());
afterEach(() => {
  vi.restoreAllMocks();
  nameWorkerDatabase(null);

  act(() => usePendingNotesStore.setState({ bySession: {} }));
});

function choose(id: string, worktreePath?: string) {
  const next = { ...SETUP, worktreePath, branchName: worktreePath ? 'feature' : undefined };
  act(() => moveDraft(id, getDraftConfig(id), next, () => patchDraftConfig(id, next)));
}

it('captures after setup and a worktree pick without reopening the preview', async () => {
  mount(<Preview />);
  const id = await openDraft();
  choose(id, '/tree');
  nameWorkerDatabase('primary');
  await capture();
  expect(contentOf(id).items).toMatchObject([{ kind: 'capture' }]);
  expect(toast.warning).not.toHaveBeenCalled();
});

it('drops an image that finishes after the worktree changes', async () => {
  mount(<Preview />);
  const id = await openDraft();
  const image = deferred<Uint8Array<ArrayBuffer>>();
  preview.handle.capture.mockReturnValueOnce(image.promise);
  await capture();
  choose(id, '/tree');
  await act(async () => image.resolve(new Uint8Array([0])));
  expect(contentOf(id).items).toEqual([]);
  expect(toast.warning).toHaveBeenCalledWith('The session changed during the capture', expect.anything());
});

it('adds a capture that finishes after the first message went out', async () => {
  mount(<Preview />);
  const id = await openDraft();
  const image = deferred<Uint8Array<ArrayBuffer>>();
  preview.handle.capture.mockReturnValueOnce(image.promise);
  await capture();
  await type('start');
  await send();
  expect(prompts()).toEqual(['start']);
  await act(async () => image.resolve(new Uint8Array([0])));
  expect(contentOf(id).items).toMatchObject([{ kind: 'capture' }]);
});

it('adds a picture note written before the first message went out', async () => {
  stubPictures();
  mount(<Picture />);
  const id = await openDraft();
  notePicture('make this blue');
  await type('start');
  await send();
  expect(prompts()).toEqual(['start']);
  fireEvent.click(screen.getByTestId('image-add'));
  expect(contentOf(id).items).toMatchObject([{ kind: 'capture', note: 'make this blue' }]);
});

it('keeps a picture note on screen, and says why, when the folder changed under it', async () => {
  stubPictures();
  mount(<Picture />);
  const id = await openDraft();
  notePicture('make this blue');
  choose(id, '/tree');
  fireEvent.click(screen.getByTestId('image-add'));
  expect(contentOf(id).items).toEqual([]);
  expect(screen.getByDisplayValue('make this blue')).toBeVisible();
  expect(toast.warning).toHaveBeenCalledWith('This picture belongs to another session or folder', expect.anything());
});

it('offers Undo for a comment typed after picking a worktree', async () => {
  mount(<Editor />);
  const id = await openDraft();
  choose(id, '/tree');
  comment();
  choose(id);
  expect(toast.info).toHaveBeenCalledWith(
    'Draft changed',
    expect.objectContaining({ description: expect.stringMatching(/1 code note/) }),
  );
  act(() => toast.info.mock.lastCall![1].action.onClick());
  expect(screen.getByDisplayValue('unfinished')).toBeVisible();
});

it('shows a pending file comment on reopen after first send and accepts a capture', async () => {
  mount(
    <>
      <Editor />
      <Preview />
    </>,
  );
  const id = await openDraft();
  choose(id, '/tree');
  fireEvent.click(screen.getByText('Toggle file'));
  fireEvent.click(screen.getByText('Toggle file'));
  comment();
  await type('start');
  await send();
  expect(prompts()).toEqual(['start']);
  fireEvent.click(screen.getByText('Toggle file'));
  fireEvent.click(screen.getByText('Toggle file'));
  expect(screen.getByDisplayValue('unfinished')).toBeVisible();
  await capture();
  expect(contentOf(id).items).toMatchObject([{ kind: 'capture' }]);
});

it('leaves Stop available while the editor holds an unfinished comment', async () => {
  startDaemon();
  try {
    mount(
      <>
        <Controls />
        <Editor />
      </>,
    );
    await openDraft();
    await type('start');
    await send();
    const first = acp.promptCalls[0]!;
    await act(async () => first.insert('first'));
    act(() => acp.emitUpdate(first.request.sessionId, { sessionUpdate: 'state_update', state: 'running' }));
    await screen.findByTestId('chat-composer-cancel');
    comment();
    fireEvent.click(screen.getByTestId('chat-composer-cancel'));
    await waitFor(() => expect(acp.cancelCalls).toContain(first.request.sessionId));
    expect(screen.getByDisplayValue('unfinished')).toBeVisible();
  } finally {
    stopDaemon();
  }
});

it('ignores a second Send during the file check without a false failure', async () => {
  mount(
    <>
      <Editor />
      <Controls />
    </>,
  );
  await openDraft();
  comment('inspect this');
  fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
  await flush();
  const button = screen.getByTestId('chat-composer-send');
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain('inspect this');
  expect(toast.error).not.toHaveBeenCalled();
});

it('saves a knowledge command without including a pending comment', async () => {
  mount(
    <>
      <Editor />
      <Controls />
    </>,
  );
  await openDraft();
  await type('start');
  await send();
  comment();
  await type('Save to project knowledge: Keep navy');
  fireEvent.click(screen.getByRole('button', { name: /^Send/ }));
  await flush();
  expect(readLocalKnowledge('p1')).toContain('Keep navy');
  expect(screen.getByDisplayValue('unfinished')).toBeVisible();
});
