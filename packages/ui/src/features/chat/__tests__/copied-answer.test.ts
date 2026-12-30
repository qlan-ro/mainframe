import { afterEach, expect, it, vi } from 'vitest';

const worker = vi.hoisted(() => ({ id: 'home' }));
vi.mock('@/lib/daemon/active-daemon', () => ({ getActiveDaemon: () => worker }));
import { pastedAnswer, rememberCopy } from '../copied-answer';

const copied = { text: 'A day late.', chatId: 'c1', title: 'Refunds', messageId: 'a1' };
afterEach(() => {
  worker.id = 'home';
});

it.each([
  ['the session it was copied in', copied, 'A day late.', 'c1'],
  ['text copied somewhere else since', copied, 'Something else.', 'c2'],
  ['one word, such as a path', { ...copied, text: 'src/a.ts' }, 'src/a.ts', 'c2'],
])('leaves %s to the field', (_case, copy, text, chat) => {
  rememberCopy(copy);
  expect(pastedAnswer(text, chat)).toBeUndefined();
});

it('links to the session only on the worker that has it', () => {
  rememberCopy(copied);
  expect(pastedAnswer('A day late.', undefined)?.from).toEqual({
    title: 'Refunds',
    place: { chatId: 'c1', messageId: 'a1' },
  });
  worker.id = 'studio';
  expect(pastedAnswer('A day late.', 'c1')?.from).toEqual({ title: 'Refunds' });
});
