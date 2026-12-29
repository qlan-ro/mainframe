import { expect, it } from 'vitest';
import { parsed } from '../record';

const old = {
  ...{ id: 'r', account: '', worker: 'local', chat: 'c', key: 'k', by: 'w', state: 'failed', at: 1, temporary: false },
  draft: {
    text: 'last words',
    composition: {
      committed: [
        { id: 's0', quote: null, text: 'intro' },
        { id: 's1', quote: 'first', text: 'about it', source: 'From the reply' },
        { id: 's2', quote: 'bare', text: '' },
      ],
      liveQuote: { id: 's3', text: 'live', markdown: true },
    },
    items: [{ kind: 'capture', id: 'c1', type: 'screenshot', note: 'wide', selection: true, imageDataUrl: '' }],
    attachments: [],
    references: {},
  },
};

it('reads a message saved with quotes in its text without losing a word', () => {
  const draft = parsed(JSON.stringify(old))!.draft!;
  expect(draft.text).toBe('intro\n\nlast words');
  expect(draft.items).toEqual([
    { kind: 'quote', id: 's1', quote: 'first', note: 'about it', source: 'From the reply' },
    { kind: 'quote', id: 's2', quote: 'bare', note: '' },
    { kind: 'quote', id: 's3', quote: 'live', note: '', markdown: true },
    expect.objectContaining({ id: 'c1', note: 'wide' }),
  ]);
});
