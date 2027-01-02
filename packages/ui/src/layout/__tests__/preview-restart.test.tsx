import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HtmlPreviewFrame } from '@/features/chat/tools/html-preview/HtmlPreviewFrame';
import { WorkspaceDocument } from '@/features/url-tab/WorkspaceDocument';

const report = { html: '<button>Next</button>', images: {}, scripts: {}, styles: {} };
const document = { absolutePath: '/demo/chart.html', access: 'project' as const, hostUrl: '/host', report };
const chat = (ticket: string) => (
  <HtmlPreviewFrame
    url={'/preview/chart?ticket=' + ticket}
    title="Chart"
    testId="chart"
    height={320}
    onHeight={vi.fn()}
  />
);
const workspace = () => <WorkspaceDocument document={document} title="Chart" onReady={vi.fn()} onFailure={vi.fn()} />;

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

function restart(unmount: () => void) {
  const snapshot = new Map<string, string>();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    snapshot.set(key, localStorage.getItem(key)!);
  }
  unmount();
  for (const [key, value] of snapshot) localStorage.setItem(key, value);
}

it.each([
  { name: 'chat', page: chat },
  { name: 'workspace', page: workspace },
])('holds a $name page after a restart during startup and lets the reader run and stop it', ({ page }) => {
  const first = render(page('first'));
  expect(screen.getByTitle('Chart')).toBeInTheDocument();
  restart(first.unmount);
  const second = render(page('fresh'));
  expect(screen.queryByTitle('Chart')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Run' }));
  expect(screen.getByTitle('Chart')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Stop page' }));
  expect(screen.queryByTitle('Chart')).toBeNull();
  second.unmount();
  render(page('again'));
  expect(screen.queryByTitle('Chart')).toBeNull();
});

it.each([0, 1100])('checks startup %i ms after the first height message', (elapsed) => {
  vi.useFakeTimers();
  const first = render(chat('first'));
  const source = screen.getByTitle<HTMLIFrameElement>('Chart').contentWindow;
  fireEvent(window, new MessageEvent('message', { source, data: { type: 'mainframe-preview-height', height: 360 } }));
  vi.advanceTimersByTime(elapsed);
  restart(first.unmount);
  render(chat('fresh'));
  if (!elapsed) return expect(screen.queryByTitle('Chart')).toBeNull();
  expect(screen.getByTitle('Chart')).toBeInTheDocument();
});
