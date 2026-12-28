import { expect, it } from 'vitest';
import { findMainChat, mainChatHeading } from '../main-chat-quote';

it.each([
  ['cut, with a time', true, '11:41 AM'],
  ['whole, on a 24-hour clock', false, '23:05'],
  ['whole, without a time', false, undefined],
])('finds the main chat in what was sent: %s', (_how, cut, until) => {
  const heading = mainChatHeading(cut, until);
  const sent = `> ${heading}\n>\n> You: Question\n\nWhy so?`;
  expect(findMainChat(sent)).toMatchObject({ until });
  expect(findMainChat(`Before it\n\n${heading}\n\nYou: Question`)).toMatchObject({ until });
});

it('takes no other mention for it', () => {
  expect(findMainChat('Look at the main chat so far')).toBeUndefined();
});
