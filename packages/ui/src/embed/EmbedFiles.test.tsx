import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { show } from '@/features/chat/messages/turn/__tests__/transcript-harness';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { EmbedFiles } from './EmbedFiles';
import { EmbedPages, applyPageCommand } from './EmbedPages';
import { installTouchTranscript } from './touch-transcript';

const mocks = vi.hoisted(() => ({ page: vi.fn(), content: vi.fn() }));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.page }));
vi.mock('@/lib/api/files', async (original) => ({ ...(await original<object>()), getExternalFile: mocks.content }));

const posted: { type: string; page?: object | null }[] = [];
const page = () => posted.filter(({ type }) => type === 'page').pop()?.page;
const command = (action: 'back' | 'close') =>
  act(async () => applyPageCommand({ version: 1, type: 'page', chatId: 'chat', action }));

beforeEach(() => {
  posted.length = 0;
  window.ReactNativeWebView = { postMessage: (json) => void posted.push(JSON.parse(json)) };
  useActiveBasesStore.getState().setActiveBases({ worktreePath: '/srv/lamps' }, null);
});
afterEach(() => {
  delete window.ReactNativeWebView;
  delete document.documentElement.dataset.transcriptDensity;
  useActiveBasesStore.setState(useActiveBasesStore.getInitialState());
});
const open = (path: string, line?: number) =>
  act(async () => emitSurfaceIntent({ type: 'open-file', path, line, character: line === undefined ? undefined : 0 }));

const showFiles = () => show([], { children: <EmbedFiles /> });
const showInApp = () => {
  installTouchTranscript();
  show([], {
    children: (
      <EmbedPages chatId="chat">
        <EmbedFiles />
      </EmbedPages>
    ),
  });
};

it('opens a tapped page over the transcript, says when it cannot, and closes', async () => {
  showFiles();
  mocks.page.mockResolvedValueOnce({ absolutePath: '/tmp/x.html', access: 'external', srcDoc: '<h1>X</h1>' });
  await open('/tmp/x.html');
  expect(screen.getByRole('dialog', { name: 'x.html' })).toBeInTheDocument();
  expect(screen.getByTitle('x.html')).toHaveAttribute('srcdoc', '<h1>X</h1>');
  fireEvent.click(screen.getByTestId('dialog-close'));
  expect(screen.queryByRole('dialog')).toBeNull();

  mocks.page.mockRejectedValueOnce(new Error('File not found'));
  await open('/tmp/gone.html');
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load the file');
});

it('shows code at the line asked for, and Markdown as it reads', async () => {
  showFiles();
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

it('opens a report’s link over it, goes back one page at a time, and closes them all at once', async () => {
  mocks.content.mockImplementation(async (_port: number, path: string) =>
    path.endsWith('delivery-costs.md') ? '# Delivery costs' : 'All offers are in [the costs](delivery-costs.md).',
  );
  showInApp();
  expect(page()).toBeNull();
  await open('reports/spring-prices.md');
  expect(page()).toMatchObject({ kind: 'file', title: 'spring-prices.md' });
  expect(page()).not.toHaveProperty('from');
  expect(screen.queryByTestId('dialog-close')).toBeNull();
  const report = screen.getByRole('dialog', { name: 'spring-prices.md' });

  await act(async () => fireEvent.click(screen.getByText('the costs')));
  expect(mocks.content.mock.lastCall?.[1]).toBe('reports/delivery-costs.md');
  expect(screen.getByRole('heading', { name: 'Delivery costs' })).toBeInTheDocument();
  expect(page()).toMatchObject({ title: 'delivery-costs.md', from: 'spring-prices.md' });

  await command('back');
  expect(page()).toMatchObject({ title: 'spring-prices.md' });
  expect(screen.getByRole('dialog', { name: 'spring-prices.md' })).toBe(report);

  await act(async () => fireEvent.click(screen.getByText('the costs')));
  await command('close');
  expect(page()).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('shows a report’s own picture, and names one that did not load until another try brings it', async () => {
  const picture = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('AAAA');
  mocks.content.mockImplementation(async (_port: number, path: string) =>
    path.endsWith('.png') ? picture(path) : '![The cost](delivery-cost.png)',
  );
  showInApp();
  await open('reports/spring-prices.md');
  expect(screen.getByRole('status')).toHaveTextContent('Couldn’t load delivery-cost.png');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(screen.getByAltText('The cost')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
  expect(picture.mock.calls).toEqual([
    ['/srv/lamps/reports/delivery-cost.png'],
    ['/srv/lamps/reports/delivery-cost.png'],
  ]);

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'View image full size' })));
  expect(page()).toMatchObject({ kind: 'picture', title: 'delivery-cost.png' });
  await command('back');
  expect(page()).toMatchObject({ kind: 'file', title: 'spring-prices.md' });
});
