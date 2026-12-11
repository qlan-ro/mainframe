import { it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { MessageRenderBoundary } from '../MessageRenderBoundary';

function Boom(): never {
  throw new Error('kaboom');
}

afterEach(() => void vi.restoreAllMocks());

it('drops a message that throws, keeps the ones around it, and logs why', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React's own report of the caught error
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { container } = render(
    <>
      <MessageRenderBoundary>before </MessageRenderBoundary>
      <MessageRenderBoundary>
        <Boom />
      </MessageRenderBoundary>
      <MessageRenderBoundary>after</MessageRenderBoundary>
    </>,
  );
  expect(container.textContent).toBe('before after');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('[message-render-boundary]'), 'kaboom');
});
