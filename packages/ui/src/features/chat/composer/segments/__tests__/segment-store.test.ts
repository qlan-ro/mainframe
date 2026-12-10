/** The quotes and prose a draft stacks above the live field, per thread. */
import { beforeEach, expect, it } from 'vitest';
import { useComposerSegments } from '../segment-store';

const store = () => useComposerSegments.getState();
const composition = (threadId: string) => store().byThread[threadId];

beforeEach(() => useComposerSegments.setState({ byThread: {} }));

it('a new quote commits what was typed under the last one, in order, and a dismissed one keeps its prose', () => {
  store().append('t1', { quote: 'Q1', liveText: 'intro' });
  const q1 = composition('t1')!.liveQuote!;
  store().append('t1', { quote: 'Q2', liveText: '  ' });
  const q2 = composition('t1')!.liveQuote!;
  store().append('t1', { quote: 'Q3', liveText: 'about Q2' });
  const [intro] = composition('t1')!.committed;
  expect(composition('t1')).toEqual({
    committed: [
      { id: expect.any(String), quote: null, text: 'intro' },
      { id: q1.id, quote: 'Q1', text: '  ' },
      { id: q2.id, quote: 'Q2', text: 'about Q2' },
    ],
    liveQuote: { id: expect.any(String), text: 'Q3' },
  });

  // Nothing is left of a segment whose prose is blank; the others keep their ids.
  store().dismiss('t1', q1.id);
  expect(composition('t1')!.committed).toEqual([intro, { id: q2.id, quote: 'Q2', text: 'about Q2' }]);
  store().dismiss('t1', q2.id);
  store().dismiss('t1', composition('t1')!.liveQuote!.id);
  expect(composition('t1')).toEqual({
    committed: [intro, { id: q2.id, quote: null, text: 'about Q2' }],
    liveQuote: null,
  });
});

it('a composition survives everything another thread does', () => {
  store().append('a', { quote: 'Q1', liveText: '' });
  const before = composition('a');
  expect(before).toEqual({ committed: [], liveQuote: { id: expect.any(String), text: 'Q1' } });

  store().append('b', { quote: 'Q2', liveText: 'x' });
  store().dismiss('b', composition('b')!.liveQuote!.id);
  store().clear('b');
  store().dismiss('never-seen', 'some-id');
  expect(composition('a')).toBe(before);
  expect(composition('b')).toEqual({ committed: [], liveQuote: null });
  expect(composition('never-seen')).toBeUndefined();
});
