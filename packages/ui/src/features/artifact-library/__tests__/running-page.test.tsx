import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RunningPage } from '../RunningPage';
import { previewWorker } from './preview-fixtures';

const SRC = 'http://127.0.0.1:49152/api/html-preview-document/artifact/page?ticket=t';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function run() {
  const worker = previewWorker();
  const open = vi.fn(async () => ({
    permissions: { network: false, savedData: false, actions: false },
    sandbox: 'allow-scripts',
    src: SRC,
  }));
  const target = { kind: 'draft', id: 'draft-1', version: 1 } as const;
  render(<RunningPage run={{ previews: { ...worker.api, openPreview: open }, target }} path="index.html" />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  return open;
}

function refuse(directive: string, uri: string) {
  const event = Object.assign(new Event('securitypolicyviolation'), { effectiveDirective: directive, blockedURI: uri });
  fireEvent(document, event);
}

it('says that the app can’t show the page when its address is blocked, even after a load event', async () => {
  const open = await run();
  refuse('img-src', 'http://127.0.0.1:49152');
  refuse('frame-src', 'https://elsewhere.example');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  refuse('frame-src', 'http://127.0.0.1:49152');
  fireEvent.load(screen.getByTestId('html-preview-frame'));
  expect(screen.getByRole('alert')).toHaveTextContent('can’t show pages from this worker');

  fireEvent.click(screen.getByTestId('artifact-run-retry'));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(open).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('says that the page didn’t load after a while, and still shows it when it arrives late', async () => {
  await run();
  await act(() => vi.advanceTimersByTimeAsync(14_999));
  expect(screen.getByText('Starting the page…')).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByRole('alert')).toHaveTextContent('The page didn’t load.');
  fireEvent.load(screen.getByTestId('html-preview-frame'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
