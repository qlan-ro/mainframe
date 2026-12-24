import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useSandboxStore } from '@/store/sandbox';
import { resetConsoleDrawers } from '../console-drawer';
import { ConsolePane } from '../ConsolePane';

const SCOPE = 'proj-1:/repo';

beforeEach(() => {
  resetConsoleDrawers();
  useSandboxStore.setState({
    logsOutput: [
      { seq: 1, scopeKey: SCOPE, name: 'dev', data: 'Starting server…', stream: 'stdout' },
      { seq: 2, scopeKey: SCOPE, name: 'dev', data: 'Error: port in use', stream: 'stderr' },
      { seq: 3, scopeKey: SCOPE, name: 'api', data: 'other process', stream: 'stdout' },
      { seq: 4, scopeKey: 'proj-2:/other', name: 'dev', data: 'other scope', stream: 'stdout' },
    ],
  });
});

it('shows the process’s own lines as selectable text, marks stderr, and clears only those', () => {
  render(<ConsolePane scopeKey={SCOPE} processName="dev" />);
  const log = screen.getByTestId('run-console-log-lines');
  expect(log).toHaveClass('mf-editor-selectable');
  expect([...log.children].map((line) => [line.textContent, line.getAttribute('data-stream')])).toEqual([
    ['Starting server…', 'stdout'],
    ['Error: port in use', 'stderr'],
  ]);
  fireEvent.click(screen.getByTestId('run-console-clear'));
  expect(useSandboxStore.getState().logsOutput.map((line) => line.seq)).toEqual([3, 4]);
});

it('keeps the drawer folded to its last line, then opens it to a log that can be dragged taller, down to 60px', () => {
  render(<ConsolePane scopeKey={SCOPE} processName="dev" variant="drawer" />);
  expect(screen.getByText('Error: port in use')).toBeInTheDocument();
  expect(screen.queryByText('Starting server…')).toBeNull();
  expect(screen.queryByTestId('run-console-resize')).toBeNull();

  fireEvent.click(screen.getByTestId('run-console-drawer-toggle'));
  expect(screen.getByText('Starting server…')).toBeInTheDocument();
  const handle = screen.getByTestId('run-console-resize');
  const area = screen.getByTestId('run-console-log-area');
  expect(area.style.height).toBe('150px');
  fireEvent.pointerDown(handle, { clientY: 300, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: 250, pointerId: 1 });
  expect(area.style.height).toBe('200px');
  fireEvent.pointerMove(handle, { clientY: 700, pointerId: 1 });
  expect(area.style.height).toBe('60px');
  fireEvent.pointerUp(handle, { pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: 100, pointerId: 1 });
  expect(area.style.height).toBe('60px');
});

it('breaks lines only where the process did, and folds to the last of them', () => {
  const chunk = (seq: number, data: string) => ({ seq, scopeKey: SCOPE, name: 'dev', data, stream: 'stdout' as const });
  useSandboxStore.setState({
    logsOutput: [
      chunk(1, 'VITE rea'),
      chunk(2, 'dy\n\n  Local: http://local'),
      chunk(3, 'host:5173/\n'),
      chunk(4, '\n'),
    ],
  });
  render(<ConsolePane scopeKey={SCOPE} processName="dev" variant="drawer" />);
  expect(screen.getByText('Local: http://localhost:5173/')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('run-console-drawer-toggle'));
  const log = screen.getByTestId('run-console-log-lines');
  expect(log).toHaveClass('whitespace-pre-wrap');
  expect([...log.children].map((part) => part.tagName)).toEqual(['SPAN', 'SPAN', 'SPAN', 'SPAN']);
});
