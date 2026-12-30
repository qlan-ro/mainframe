import { expect, it } from 'vitest';
import { attempt, clear } from '../src/sessions/message-attempt.js';

it('keeps the request ID of a retry, asks for a new one for new text, and keeps what was typed during a send', () => {
  let ids = 0;
  const newId = () => `r${++ids}`;
  const first = attempt({ text: 'Ship it' }, newId);
  expect(first.attempt.requestId).toBe('r1');
  expect(attempt(first, newId)).toEqual(first);
  const edited = attempt({ ...first, text: 'Ship it today' }, newId);
  expect(edited.attempt).toEqual({ requestId: 'r2', text: 'Ship it today' });
  expect(clear(edited, 'Ship it today')).toBeUndefined();
  expect(clear(edited, 'Ship it')).toEqual({ text: 'Ship it today' });
  expect(clear(undefined, 'Ship it')).toBeUndefined();
});
