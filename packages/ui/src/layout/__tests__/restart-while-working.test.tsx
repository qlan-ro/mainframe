import {
  mount,
  openDraft,
  prompts,
  toast,
  type,
  flush,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { parkDraft } from '@/features/chat/runtime/draft-stash';
import { usePendingNotesStore } from '@/features/editor/inline-comments/pending-notes-store';
import { useDraftConfigStore } from '@/features/sessions/runtime/draft-config';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { Controls, Editor, project, comment } from '@/features/sessions/runtime/__tests__/draft-workspace';
import { getHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { UpdateButton } from '../UpdateButton';

afterEach(() => {
  act(() => {
    forgetWorkers(() => true);
    usePendingNotesStore.setState({ bySession: {} });
    useDraftConfigStore.setState({ drafts: new Map() });
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
  act(() => useAppUpdate.setState({ status: { state: 'not-available' } }));
});

it('starts the countdown after a new session was sent while waiting', async () => {
  let work = 1;
  const { updates } = getHost();
  vi.spyOn(updates, 'liveWork').mockImplementation(async () => work);
  const install = vi.spyOn(updates, 'install').mockResolvedValue(undefined);
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  mount(
    <>
      <Controls />
      <UpdateButton />
    </>,
  );
  await openDraft();
  fireEvent.pointerDown(screen.getByTestId('title-bar-update'), { button: 0 });
  fireEvent.click(await screen.findByTestId('title-bar-update-wait'));
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await type('start');
  await act(async () => void fireEvent.click(screen.getByTestId('chat-composer-send')));
  expect(prompts()).toEqual(['start']);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  work = 0;
  await screen.findByRole('button', { name: 'Restarting soon' }, { timeout: 3000 });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10000);
  });
  expect(toast.error).not.toHaveBeenCalled();
  expect(install).toHaveBeenCalledExactlyOnceWith(0);
});

it.each(['file', 'temporary'])('names the draft before and after a refusal for %s', async (reason) => {
  const install = vi.spyOn(getHost().updates, 'install').mockResolvedValue(undefined);
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  mount(
    <>
      <Editor />
      <UpdateButton />
    </>,
  );
  const id = await openDraft();
  if (reason === 'file') {
    project('other');
    comment();
  } else {
    act(() => patchDraftConfig(id, { temporary: true }));
    await type('private');
  }
  fireEvent.pointerDown(screen.getByTestId('title-bar-update'), { button: 0 });
  const line = screen.getByTestId('title-bar-update-losses').textContent;
  expect(line).toMatch(/New session.*this Mac/);
  expect(line).toContain(reason === 'file' ? 'a.ts' : 'temporary');
  fireEvent.click(screen.getByTestId('title-bar-update-app'));
  expect(install).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith(line);
});

it('does not strand the update on an unreachable unloaded session', async () => {
  const install = vi.spyOn(getHost().updates, 'install').mockResolvedValue(undefined);
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  mount(<UpdateButton />);
  await openDraft();
  parkDraft('no-such-session', { text: 'unknown privacy', attachments: [] });
  fireEvent.pointerDown(screen.getByTestId('title-bar-update'), { button: 0 });
  fireEvent.click(screen.getByTestId('title-bar-update-app'));
  await flush();
  expect(install).toHaveBeenCalledOnce();
  expect(toast.error).not.toHaveBeenCalled();
});
