/** What makes a session row in the `@` menu a session: its test id, its glyph, and the recorded label and path. */
import { beforeEach, expect, it } from 'vitest';
import type { TriggerItem } from '@/components/trigger-engine/types';
import { useSessionReferences } from '../session-reference-store';
import { createSessionInsertion, sessionItemGlyph, sessionItemTestId } from '../session-trigger-wiring';

const session = (id: string): TriggerItem => ({ id, type: 'session', label: 'Fix foo handling' });
const PATHS = new Map([
  ['chat-1', '/tmp/chat-1.jsonl'],
  ['chat-2', '/tmp/chat-2.jsonl'],
]);
const recorded = () => useSessionReferences.getState().byThread;

beforeEach(() => useSessionReferences.setState({ byThread: {} }));

it('gives a session row, and no other, its own test id and glyph', () => {
  const file: TriggerItem = { id: 'src/App.tsx', type: 'file', label: '@src/App.tsx' };
  expect(sessionItemTestId(session('chat-1'))).toBe('composer-mention-session-chat-1');
  expect(sessionItemGlyph(session('chat-1'))).not.toBeNull();
  expect(sessionItemTestId(file)).toBeUndefined();
  expect(sessionItemGlyph(file)).toBeNull();
});

it('records each picked session once, under the label its token carries', () => {
  const { resolveSessionLabel, onInserted } = createSessionInsertion({ threadId: 'thread-1', pathByChatId: PATHS });
  // The trigger engine serializes the token, then reports the insertion.
  const pick = (item: TriggerItem) => {
    const label = resolveSessionLabel(item);
    onInserted(item);
    return label;
  };

  expect(pick(session('chat-1'))).toBe('Fix foo handling');
  expect(pick(session('chat-1'))).toBe('Fix foo handling');
  expect(recorded()).toEqual({ 'thread-1': { 'Fix foo handling': '/tmp/chat-1.jsonl' } });

  expect(pick(session('chat-2'))).toBe('Fix foo handling (2)');
  expect(recorded()).toEqual({
    'thread-1': { 'Fix foo handling': '/tmp/chat-1.jsonl', 'Fix foo handling (2)': '/tmp/chat-2.jsonl' },
  });
});

it('records nothing without a thread or a transcript path', () => {
  createSessionInsertion({ threadId: null, pathByChatId: PATHS }).onInserted(session('chat-1'));
  createSessionInsertion({ threadId: 'thread-1', pathByChatId: new Map() }).onInserted(session('chat-1'));
  expect(recorded()).toEqual({});
});
