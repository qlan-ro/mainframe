/** Quoting in one chat never touches the message being written in another. Real composers: the main one and a tab's. */
import { useMemo, type ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  AuiConfig,
  AuiProvider,
  ComposerPrimitive,
  ExternalThread,
  useAui,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { draftItemsOf } from '../../composer/draft-content/draft-content-store';
import { useQuoteMessage } from '../use-quote-message';

vi.mock('../../runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'side' }));

const NONE: ThreadMessage[] = [];
const Field = ({ label }: { label: string }) => (
  <ComposerPrimitive.Root>
    <ComposerPrimitive.Input aria-label={label} />
  </ComposerPrimitive.Root>
);
function Main({ children }: { children: ReactNode }) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages: NONE, onNew: async () => {} });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Field label="Main" />
      {children}
    </AssistantRuntimeProvider>
  );
}
function Side({ children }: { children: ReactNode }) {
  const aui = useAui();
  const thread = ExternalThread({ messages: NONE, isRunning: false, onNew: () => undefined });
  const config = useMemo(() => AuiConfig({ thread }), []);
  return (
    <AuiProvider extends={aui} config={config}>
      <Field label="Side" />
      {children}
    </AuiProvider>
  );
}
function QuotePoint() {
  const quote = useQuoteMessage();
  return <button onClick={() => quote('Second option')}>Quote</button>;
}

it('adds the quote to the chat it is in and leaves the typed text of both chats alone', () => {
  render(
    <Main>
      <Side>
        <QuotePoint />
      </Side>
    </Main>,
  );
  fireEvent.change(screen.getByLabelText('Main'), { target: { value: 'unsent in main' } });
  fireEvent.change(screen.getByLabelText('Side'), { target: { value: 'about the first' } });
  fireEvent.click(screen.getByText('Quote'));
  expect(screen.getByLabelText('Main')).toHaveValue('unsent in main');
  expect(screen.getByLabelText('Side')).toHaveValue('about the first');
  expect(draftItemsOf('side')).toEqual([expect.objectContaining({ kind: 'quote', quote: 'Second option' })]);
  expect(draftItemsOf('main')).toEqual([]);
});
