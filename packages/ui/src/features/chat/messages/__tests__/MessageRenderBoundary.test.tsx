import { it, expect, vi, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { MessageRenderBoundary } from '../MessageRenderBoundary';

const message = vi.hoisted(() => ({ content: ['broken'], missing: false, notify: () => {} }));
vi.mock('../../view-model/message-data', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useMessageSelector: (read: (row: object) => unknown) =>
      useSyncExternalStore(
        (notify) => {
          message.notify = notify;
          return () => {};
        },
        () => {
          if (message.missing) throw new Error('missing message scope');
          return read(message);
        },
      ),
  };
});

function Boom(): never {
  throw new Error('kaboom');
}

afterEach(() => {
  message.missing = false;
  vi.restoreAllMocks();
});

it('keeps the inline error between adjacent messages when even the scope lookup throws', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  message.missing = true;
  const { container } = render(
    <>
      before{' '}
      <MessageRenderBoundary>
        <Boom />
      </MessageRenderBoundary>
      after
    </>,
  );
  expect(container.textContent).toBe('before Couldn’t display this message.after');
});

it('marks a message that throws until its content changes, keeps the ones around it, and logs why', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React's own report of the caught error
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const rows = (broken: boolean) => (
    <>
      <MessageRenderBoundary>before </MessageRenderBoundary>
      <MessageRenderBoundary>{broken ? <Boom /> : 'recovered '}</MessageRenderBoundary>
      <MessageRenderBoundary>after</MessageRenderBoundary>
    </>
  );
  const { container, rerender } = render(rows(true));
  expect(container.textContent).toBe('before Couldn’t display this message.after');
  rerender(rows(false));
  expect(container.textContent).toContain('Couldn’t display this message.');
  act(() => {
    message.content = ['updated'];
    message.notify();
  });
  expect(container.textContent).toBe('before recovered after');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('[message-render-boundary]'), 'kaboom');
});
