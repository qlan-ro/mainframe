import { expect, it } from 'vitest';
import { groupSummary } from '../group-summary';
import { bash, call } from './fixtures';

const read = (file: string) => call('Read', { file_path: file });
const edit = (file: string) => call('Edit', { file_path: file });

it('names each category once, in the fixed order, whatever order the calls came in', () => {
  expect(groupSummary([bash('pnpm test'), read('/a.ts'), call('Grep', { pattern: 'x' })])).toEqual({
    label: 'Read files, ran a command',
    kind: 'explore',
  });
  expect(
    groupSummary([call('WebSearch', { query: 'q' }), edit('/a.ts'), bash('ls'), call('mcp__github__get_issue', {})]),
  ).toEqual({ label: 'Used Github, edited a file, ran a command, searched the web', kind: 'mcp' });
});

it('says past tense, sentence case first, and the number the calls make', () => {
  expect(groupSummary([bash('a'), bash('b')]).label).toBe('Ran commands');
  expect(groupSummary([call('WebFetch', { url: 'a' }), call('WebFetch', { url: 'b' })]).label).toBe('Fetched pages');
  expect(groupSummary([call('WebSearch', {}), call('WebSearch', {})]).label).toBe('Searched the web');
});

it('says "Edited a file" for one file however often it changed, and "Edited files" for more', () => {
  expect(groupSummary([edit('/a.ts'), edit('/a.ts')])).toEqual({ label: 'Edited a file', kind: 'edit' });
  expect(groupSummary([edit('/a.ts'), call('Write', { file_path: '/b.ts' })]).label).toBe('Edited files');
});

it('reads a command that only read or searched as exploration', () => {
  const search = bash('rg foo', {
    providerMetadata: { codex: { commandActions: [{ type: 'search', command: 'rg foo', query: 'foo' }] } },
  });
  expect(groupSummary([search, read('/a.ts')])).toEqual({ label: 'Read files', kind: 'explore' });
});

it('names other tools by name, as they came, and never counts steps', () => {
  const { label } = groupSummary([call('TodoWrite', {}), bash('x'), call('NotebookEdit', {}), call('TodoWrite', {})]);
  expect(label).toBe('Ran a command, called TodoWrite, called NotebookEdit');
  expect(label).not.toMatch(/\d/);
});
