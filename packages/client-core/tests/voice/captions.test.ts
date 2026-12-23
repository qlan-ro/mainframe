import { expect, it } from 'vitest';
import { addCaption, captionPiece, type CaptionPiece } from '../../src/voice/captions';

const said = (type: string, delta: unknown) => captionPiece({ type, delta });

it('follows whoever talks, and starts over when the other side does', () => {
  const pieces = [
    said('session.input_transcript.delta', 'Run the'),
    said('session.input_transcript.delta', ' tests'),
    said('session.output_transcript.delta', 'On it.'),
  ];
  const captions = pieces.reduce<CaptionPiece[]>((all, piece) => [...all, addCaption(all.at(-1) ?? null, piece!)], []);
  expect(captions.map(({ who, text }) => `${who}: ${text}`)).toEqual([
    'you: Run the',
    'you: Run the tests',
    'voice: On it.',
  ]);
});

it.each([null, 'text', { type: 'session.started' }, { type: 'session.output_transcript.delta', delta: 4 }])(
  'ignores %j',
  (message) => expect(captionPiece(message)).toBeUndefined(),
);

it('keeps the newest words of a long talk', () => {
  const { text } = addCaption({ who: 'voice', text: 'a'.repeat(390) }, { who: 'voice', text: 'the end of it' });
  expect(text).toHaveLength(400);
  expect(text.endsWith('the end of it')).toBe(true);
});
