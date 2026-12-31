import { describe, expect, it } from 'vitest';
import { parseShownResult } from '../result-show.js';

const change = {
  kind: 'change',
  chatId: 's1',
  before: 'b.png',
  after: 'a.png',
  prUrl: 'https://github.com/acme/x/pull/7',
};
const pictures = { chatId: 'coordinator', before: 'p1', after: 'p2' };
const findings = {
  kind: 'findings',
  findings: [{ severity: 'high', text: 'Retries never stop', path: 'a.ts', line: 3 }],
};
const chart = {
  kind: 'chart',
  title: 'Test time',
  points: [
    { label: 'Mon', value: 1 },
    { label: 'Tue', value: 2 },
  ],
};

describe('parseShownResult', () => {
  it('joins what the assistant sent with what the daemon added', () => {
    expect(parseShownResult(change, JSON.stringify({ shown: 'change', pictures }))).toEqual({
      kind: 'change',
      chatId: 's1',
      prUrl: change.prUrl,
      pictures,
    });
    expect(parseShownResult(findings, JSON.stringify({ shown: 'findings', folder: '/work' }))).toEqual({
      ...findings,
      folder: '/work',
    });
    expect(parseShownResult(chart, JSON.stringify({ shown: 'chart' }))).toEqual({ ...chart, style: 'bars' });
  });

  it('shows findings whose folder is gone', () => {
    expect(parseShownResult(findings, JSON.stringify({ shown: 'findings', folder: null }))).toEqual({
      ...findings,
      folder: null,
    });
  });

  it.each(['javascript:alert(1)', 'http://example.com/7', 'https://'])('shows the pictures without %s', (prUrl) => {
    const shown = parseShownResult({ ...change, prUrl }, JSON.stringify({ shown: 'change', pictures }));
    expect(shown).toEqual({ kind: 'change', chatId: 's1', prUrl: null, pictures });
  });

  it.each([
    ['a refusal', change, 'b.png: larger than 5 MB'],
    ['an answer to another kind', change, JSON.stringify({ shown: 'chart' })],
    [
      'a picture id that is a path',
      change,
      JSON.stringify({ shown: 'change', pictures: { ...pictures, after: '../x' } }),
    ],
    ['a kind of a later version', { ...chart, kind: 'map' }, JSON.stringify({ shown: 'chart' })],
    ['no input', undefined, JSON.stringify({ shown: 'chart' })],
  ])('shows nothing for %s', (_, args, answer) => {
    expect(parseShownResult(args, answer)).toBeNull();
  });
});
