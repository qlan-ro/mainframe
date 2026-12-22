/** An HTML file's tab while the chat writes that file. */
import {
  fetchFile,
  file,
  identity,
  loaded,
  markup,
  open,
  pane,
  previewListeners,
  previewStatus,
  show,
} from './workspace-html-harness';
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { emitSurfaceIntent } from '@/store/surface-intents';

const written = `${identity.worktreePath}/${file}`;
const writing = (toolCallId: string, path: string | null = written) => ({ enabled: false, live: { toolCallId, path } });

function report(status: ReturnType<typeof writing> | { enabled: boolean; live: null }) {
  previewStatus.mockResolvedValue(status);
  return act(async () => previewListeners.forEach((send) => send({ type: 'chat.html_previews_changed', chatId: 'c' })));
}

it('draws the file as it is written, then the saved one, and again when it is rewritten, in one tab', async () => {
  previewStatus.mockResolvedValue(writing('w1'));
  open(written);
  render(show());
  const id = pane().active;
  expect(await screen.findByTestId('live-html-frame')).toHaveAttribute('src', 'http://daemon/live/c/w1');
  expect(screen.getByText('Writing')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open source' })).toBeDisabled();
  expect(fetchFile).not.toHaveBeenCalled();

  await report({ enabled: false, live: null });
  await loaded(markup);
  expect(screen.queryByTestId('live-html-frame')).toBeNull();
  expect(screen.getByRole('button', { name: 'Open source' })).toBeEnabled();

  await report(writing('w2'));
  await waitFor(() => expect(screen.getByTestId('live-html-frame')).toHaveAttribute('src', 'http://daemon/live/c/w2'));
  expect(pane().tabs.map((tab) => tab.id)).toEqual([id]);
});

it.each([
  ['another file', writing('w1', '/repo/wt/other.html')],
  ['a document with no file', writing('w1', null)],
])('shows the saved file while the chat writes %s', async (_name, status) => {
  previewStatus.mockResolvedValue(status);
  open();
  render(show());
  await loaded(markup);
  expect(screen.queryByTestId('live-html-frame')).toBeNull();
});

it('follows the chat the file was opened from, not the one in the column', async () => {
  previewStatus.mockImplementation(async (chatId) =>
    chatId === 'side' ? writing('w1') : { enabled: false, live: null },
  );
  act(() => emitSurfaceIntent({ type: 'open-file', path: written, chatId: 'side' }));
  render(show());
  expect(await screen.findByTestId('live-html-frame')).toHaveAttribute('src', 'http://daemon/live/side/w1');
});

it('reads the file when what is being written can no longer be followed', async () => {
  previewStatus.mockResolvedValue(writing('gone'));
  open(written);
  render(show());
  await loaded(markup);
});
