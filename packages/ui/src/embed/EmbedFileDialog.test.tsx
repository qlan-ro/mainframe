import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { show } from '@/features/chat/messages/turn/__tests__/transcript-harness';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { EmbedFileDialog } from './EmbedFileDialog';

const mocks = vi.hoisted(() => ({ page: vi.fn(), content: vi.fn() }));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.page }));
vi.mock('@/lib/api/files', async (original) => ({ ...(await original<object>()), getExternalFile: mocks.content }));

beforeEach(() => show([], { children: <EmbedFileDialog /> }));
const open = (path: string, line?: number) =>
  act(async () => emitSurfaceIntent({ type: 'open-file', path, line, character: line === undefined ? undefined : 0 }));

it('opens a tapped page over the transcript, says when it cannot, and closes', async () => {
  mocks.page.mockResolvedValueOnce({ absolutePath: '/tmp/x.html', access: 'external', srcDoc: '<h1>X</h1>' });
  await open('/tmp/x.html');
  expect(screen.getByRole('dialog', { name: 'x.html' })).toBeInTheDocument();
  expect(screen.getByTitle('x.html')).toHaveAttribute('srcdoc', '<h1>X</h1>');
  fireEvent.click(screen.getByTestId('dialog-close'));
  expect(screen.queryByRole('dialog')).toBeNull();

  mocks.page.mockRejectedValueOnce(new Error('File not found'));
  await open('/tmp/gone.html');
  expect(screen.getByRole('alert')).toHaveTextContent('This file couldn’t be loaded.');
});

it('shows code at the line asked for, and Markdown as it reads', async () => {
  const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
  mocks.content.mockResolvedValueOnce('one\ntwo\nthree\n');
  await open('/tmp/a.ts', 1);
  const target = document.querySelector('[data-variant="highlighted"]');
  expect(target).toHaveTextContent('two');
  expect(scrolled.mock.contexts).toEqual([target]);

  mocks.content.mockResolvedValueOnce('# Plan\n\nShip it');
  await open('/tmp/plan.md');
  expect(screen.getByRole('heading', { name: 'Plan' })).toBeInTheDocument();
});
