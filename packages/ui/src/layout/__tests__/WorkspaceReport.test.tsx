import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { fetchFile, local, native, open, show, file } from './workspace-html-harness';

it.each(['ready', 'failed'])('waits for the interactive report host to signal %s', async (result) => {
  const grant = {
    absolutePath: '/repo/wt/' + file,
    access: 'worktree',
    documentId: 'd'.repeat(22),
    ticket: 't'.repeat(43),
  };
  const report = { html: '<button>Next</button>', images: {}, scripts: {}, styles: {} };
  fetchFile
    .mockResolvedValueOnce(Response.json({ success: true, data: grant }))
    .mockResolvedValueOnce(Response.json(report));
  open();
  render(show());
  const frame = await screen.findByTestId<HTMLIFrameElement>('html-preview-frame');
  expect(frame.src).toBe(local.baseUrl + '/api/html-preview-document/workspace/host');
  expect(frame).not.toHaveAttribute('srcdoc');
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  const sent = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
  fireEvent.load(frame);
  expect(native()).toBeDisabled();
  const port = sent.mock.calls[0]![1]!.transfer![0] as MessagePort;
  const received = new Promise((resolve) => {
    port.onmessage = ({ data }) => resolve(data);
  });
  port.postMessage('connected');
  expect(await received).toEqual(report);
  port.postMessage(result);
  port.close();
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  if (result === 'ready') expect(native()).toBeEnabled();
  else expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the interactive report');
});
