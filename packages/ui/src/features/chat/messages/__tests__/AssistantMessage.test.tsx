/** An assistant message drawn on its own: only the error a turn ended on. */
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AssistantMessage } from '../AssistantMessage';

let meta: { errorText?: string } = {};
vi.mock('@assistant-ui/react', () => ({
  MessagePrimitive: { Root: ({ children, ...props }: { children?: ReactNode }) => <div {...props}>{children}</div> },
  useAuiState: () => 'msg-1',
}));
vi.mock('../../view-model/message-data', async (original) => ({
  ...(await original<object>()),
  useMainframeMeta: () => meta,
}));

it.each([
  ['splits at the first blank line only', 'Headline\n\nOpenAI: one\n\ntwo', 'Headline', 'OpenAI: one\n\ntwo'],
  ['keeps a single line break in the headline', 'At capacity.\nTry again.', 'At capacity.\nTry again.', undefined],
  ['treats an empty remainder as no split', 'Only a headline\n\n', 'Only a headline\n\n', undefined],
])('%s, under its message id', (_what, errorText, headline, detail) => {
  meta = { errorText };
  render(<AssistantMessage />);
  expect(screen.getByTestId('chat-assistant-message')).toHaveAttribute('data-message-id', 'msg-1');
  const description = screen.getByTestId('chat-error-block').querySelector('.text-fail')!;
  expect(description.firstChild!.textContent).toBe(headline);
  expect(description.querySelector('.font-mono.whitespace-pre-wrap')?.textContent).toBe(detail);
});

it('renders nothing for a message without an error', () => {
  meta = {};
  expect(render(<AssistantMessage />).container).toBeEmptyDOMElement();
});
