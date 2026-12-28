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
import { useComposerSegments } from '../../composer/segments/segment-store';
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

it('takes the text typed beside the quoted reply and leaves the main chat’s unsent text alone', () => {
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
  expect(screen.getByLabelText('Side')).toHaveValue('');
  const draft = useComposerSegments.getState().byThread.side!;
  expect(draft.committed.map(({ text }) => text)).toEqual(['about the first']);
  expect(draft.liveQuote?.text).toBe('Second option');
});
