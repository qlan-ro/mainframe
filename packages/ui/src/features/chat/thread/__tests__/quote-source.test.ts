// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { quoteSource, selectedMessageId } from '../quote-source';

const at = (year: number, day: number) => new Date(year, 10, day, 23, 27);
const clock = at(2026, 24).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (date: Date, year?: 'numeric') => date.toLocaleDateString([], { day: 'numeric', month: 'short', year });

it.each([
  ['assistant', at(2026, 24), `From the reply at ${clock}`],
  ['user', at(2026, 24), `From your message at ${clock}`],
  ['assistant', at(2026, 23), `From the reply, ${day(at(2026, 23))} at ${clock}`],
  ['assistant', at(2025, 24), `From the reply, ${day(at(2025, 24), 'numeric')} at ${clock}`],
  ['assistant', undefined, 'From the reply'],
] as const)('says where a quote is from (%s, %s)', (role, createdAt, expected) => {
  expect(quoteSource({ role, createdAt }, new Date(2026, 10, 24, 23, 59))).toBe(expected);
});

it('finds the message a selection starts in, and nothing outside one', () => {
  document.body.innerHTML = '<div data-message-id="m1"><p>one <b>two</b></p></div><p id="out">three</p>';
  const from = (node: Node | null) => selectedMessageId({ anchorNode: node } as Selection);
  expect(from(document.querySelector('b')!.firstChild)).toBe('m1');
  expect(from(document.querySelector('p'))).toBe('m1');
  expect(from(document.getElementById('out')!.firstChild)).toBeUndefined();
  expect(selectedMessageId(null)).toBeUndefined();
});
