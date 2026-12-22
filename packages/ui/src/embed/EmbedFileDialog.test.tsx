import { act, fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { show } from '@/features/chat/messages/turn/__tests__/transcript-harness';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { EmbedFileDialog } from './EmbedFileDialog';

const mocks = vi.hoisted(() => ({ page: vi.fn() }));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.page }));

const open = (path: string) => act(async () => emitSurfaceIntent({ type: 'open-file', path }));

it('opens a tapped page over the transcript, says when it cannot, and closes', async () => {
  mocks.page.mockResolvedValueOnce({ absolutePath: '/tmp/x.html', access: 'external', srcDoc: '<h1>X</h1>' });
  show([], { children: <EmbedFileDialog /> });
  await open('/tmp/notes.md');
  expect(screen.queryByRole('dialog')).toBeNull();
  await open('/tmp/x.html');
  expect(screen.getByRole('dialog', { name: 'x.html' })).toBeInTheDocument();
  expect(screen.getByTitle('x.html')).toHaveAttribute('srcdoc', '<h1>X</h1>');
  fireEvent.click(screen.getByTestId('dialog-close'));
  expect(screen.queryByRole('dialog')).toBeNull();

  mocks.page.mockRejectedValueOnce(new Error('File not found'));
  await open('/tmp/gone.html');
  expect(screen.getByRole('alert')).toHaveTextContent('This file couldn’t be loaded.');
});
