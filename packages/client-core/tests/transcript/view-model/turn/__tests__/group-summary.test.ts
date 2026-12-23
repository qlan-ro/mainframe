import { expect, it } from 'vitest';
import { groupSummary } from '../../../../../src/transcript/view-model/turn/group-summary';
import { bash, call } from './fixtures';

const read = (file: string) => call('Read', { file_path: file });
const edit = (file: string) => call('Edit', { file_path: file });

it('counts each kind, in the order of weight, whatever order the calls came in', () => {
  expect(groupSummary([bash('pnpm test'), read('/a.ts'), call('Grep', { pattern: 'x' })])).toEqual({
    label: 'Read 1 file, searched 1 pattern, ran 1 command',
    kind: 'read',
  });
  expect(groupSummary([call('WebSearch', { query: 'q' }), edit('/a.ts'), call('mcp__github__get_issue', {})])).toEqual({
    label: 'Edited 1 file, searched the web, called Github',
    kind: 'edit',
  });
});

it('says how many failed after the counts, as the Whole Turn does', () => {
  expect(groupSummary([bash('node --version'), bash('pnpm --version')], 1)).toEqual({
    label: 'Ran 2 commands, 1 failed',
    kind: 'shell',
  });
});

it('counts denied calls after the failures, apart from them (#563)', () => {
  expect(groupSummary([bash('a'), bash('b'), bash('c')], 1, 1).label).toBe('Ran 3 commands, 1 failed, 1 denied');
  expect(groupSummary([bash('a'), bash('b')], 0, 1).label).toBe('Ran 2 commands, 1 denied');
});

it('counts a file once however often it was touched', () => {
  expect(groupSummary([edit('/a.ts'), edit('/a.ts'), call('Write', { file_path: '/b.ts' })]).label).toBe(
    'Edited 2 files',
  );
  expect(groupSummary([read('/a.ts'), read('/b.ts'), read('/c.ts')]).label).toBe('Read 3 files');
});

it('counts a command that only read or searched as what it did', () => {
  const search = bash('rg foo', {
    providerMetadata: { codex: { commandActions: [{ type: 'search', command: 'rg foo', query: 'foo' }] } },
  });
  expect(groupSummary([search, read('/a.ts')])).toEqual({
    label: 'Read 1 file, searched 1 pattern',
    kind: 'read',
  });
});

it('folds a long tail, and counts tools it has no word for', () => {
  const parts = [call('WebFetch', { url: 'a' }), call('mcp__github__get_issue', {}), read('a'), bash('x'), edit('b')];
  const again = [call('WebFetch', { url: 'b' }), call('mcp__github__get_issue', {})];
  expect(groupSummary([...parts, ...again]).label).toBe('Edited 1 file, read 1 file, ran 1 command, 4 more calls');
  expect(groupSummary([call('TodoWrite', {}), call('NotebookEdit', {})])).toEqual({
    label: 'Called 2 tools',
    kind: 'unknown',
  });
});

it('counts the calls to each integration server, so repeated calls read apart from one', () => {
  const issue = () => call('mcp__linear__get_issue', {});
  expect(groupSummary([issue(), bash('ls'), issue(), call('mcp__github__get_issue', {})])).toEqual({
    label: 'Ran 1 command, called Linear 2 times, called Github',
    kind: 'shell',
  });
  expect(groupSummary([issue(), issue()]).label).toBe('Called Linear 2 times');
  expect(groupSummary([issue()]).label).toBe('Called Linear');
});

it('counts looks and actions in a Mac app apart from the calls that ask for one', () => {
  const app = (name: string) => call(`mcp__mainframe__computer_${name}`, {}, { result: 'Looked at Notes' });
  const steps = [app('request_app'), app('observe'), app('act'), app('release')];
  expect(groupSummary(steps)).toEqual({ label: 'Used a Mac app 2 times', kind: 'computer' });
});
