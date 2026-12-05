import { describe, expect, it } from 'vitest';
import { buildCompactRows } from '../build-compact-rows';
import { keyed, prose, tool } from './fixtures';

const none = new Set<string>();

describe('merging calls into rows', () => {
  it('merges adjacent successful reads of distinct files and names their shared directory', () => {
    const parts = ['src/a.ts', 'src/b.ts', 'src/c.ts'].map((file_path, i) => keyed(`k${i}`, { args: { file_path } }));

    expect(buildCompactRows(parts, none)).toEqual([
      {
        type: 'tool',
        keys: ['k0', 'k1', 'k2'],
        toolCallIds: ['call-k0', 'call-k1', 'call-k2'],
        kind: 'read',
        status: 'success',
        label: 'Read 3 files in src',
      },
    ]);
  });

  it('names a repeated file once with the operation count', () => {
    const parts = [keyed('a'), keyed('b')];

    expect(buildCompactRows(parts, none)[0]).toMatchObject({ label: 'Read src/file.ts (2 reads)' });
  });

  it('does not merge across different kinds, and a shell call always stands alone', () => {
    const rows = buildCompactRows(
      [
        keyed('a'),
        keyed('b', { toolName: 'Grep', args: { pattern: 'x' } }),
        keyed('c', { toolName: 'Bash', args: { command: 'cat src/a.ts' } }),
      ],
      none,
    );

    expect(rows.map((row) => row.type === 'tool' && row.kind)).toEqual(['read', 'grep', 'shell']);
  });

  it.each([
    ['prose', prose('mid')],
    ['an edit', keyed('mid', { toolName: 'Edit', args: { file_path: 'src/x.ts' } })],
    ['a failed call', keyed('mid', { status: 'failed', result: { content: 'no', isError: true } })],
    ['a running call', keyed('mid', { status: 'in_progress', result: undefined })],
    ['reasoning', { key: 'mid', part: { type: 'reasoning' as const, text: 'hmm', running: false } }],
  ])('ends a run of reads at %s', (_, middle) => {
    const rows = buildCompactRows([keyed('a'), middle, keyed('c')], none);

    expect(rows).toHaveLength(3);
    expect(rows.map((row) => ('keys' in row ? row.keys : []))).toEqual([['a'], ['mid'], ['c']]);
  });

  it('lets blank text through without ending a run', () => {
    const rows = buildCompactRows(
      [
        keyed('a', { args: { file_path: 'src/a.ts' } }),
        prose('gap', ' \n '),
        keyed('b', { args: { file_path: 'src/b.ts' } }),
      ],
      none,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ keys: ['a', 'b'], label: 'Read 2 files in src' });
  });

  it('keeps a full card as its own passthrough entry', () => {
    expect(buildCompactRows([keyed('plan', { toolName: 'ExitPlanMode' })], none)).toEqual([
      { type: 'passthrough', keys: ['plan'] },
    ]);
  });

  it('does not merge calls without a path into a count of files', () => {
    const rows = buildCompactRows([keyed('a', { args: {} }), keyed('b', { args: {} })], none);

    expect(rows).toHaveLength(2);
  });
});

describe('labels by state', () => {
  const label = (overrides: Parameters<typeof tool>[0], pending = none) =>
    (
      buildCompactRows([{ key: 'k', part: tool({ toolCallId: 'call-k', ...overrides }) }], pending)[0] as {
        label: string;
      }
    ).label;

  it('uses the tense of the lifecycle and never reads the result text', () => {
    expect(label({ status: 'in_progress', result: undefined })).toBe('Reading src/file.ts');
    expect(label({})).toBe('Read src/file.ts');
    expect(label({ status: 'failed', result: { content: 'passed', isError: true } })).toBe(
      'Failed to read src/file.ts',
    );
    expect(label({ status: 'cancelled', result: undefined })).toBe('Stopped: read src/file.ts');
    expect(label({}, new Set(['call-k']))).toBe('Waiting for approval: read src/file.ts');
  });

  it('judges a call from an older daemon by its result, and a call with neither as unknown unless live', () => {
    expect(label({ status: undefined })).toBe('Read src/file.ts');
    expect(label({ status: undefined, result: undefined })).toBe('Read src/file.ts (status unknown)');
    expect(label({ status: undefined, result: undefined, live: true })).toBe('Reading src/file.ts');
  });

  it('never calls an empty successful result a failure, and keeps tests passing wording to recognised commands', () => {
    expect(
      label({ toolName: 'Bash', args: { command: 'pnpm test' }, result: { content: 'failed', isError: false } }),
    ).toBe('Tests passed');
    expect(
      label({
        toolName: 'Bash',
        args: { command: 'pnpm test' },
        status: 'failed',
        result: { content: 'passed', isError: true },
      }),
    ).toBe('Failed to run tests');
    expect(label({ toolName: 'Bash', args: { command: 'echo hi' } })).toBe('echo hi');
    expect(label({ toolName: 'Bash', args: { command: 'echo hi' }, status: 'in_progress', result: undefined })).toBe(
      'echo',
    );
  });
});

describe('diff totals', () => {
  const patch = (lines: string[]) => ({
    content: '',
    isError: false,
    structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines }],
  });
  const edit = (key: string, lines: string[] | null) =>
    keyed(key, {
      toolName: 'Edit',
      args: { file_path: 'src/x.ts' },
      result: lines ? patch(lines) : { content: '', isError: false },
    });

  it('sums the operation totals of merged edits', () => {
    const rows = buildCompactRows(
      [edit('a', ['+a', '+b', '+c', '-d']), edit('b', ['+1', '+2', '+3', '+4', '+5', '-6', '-7'])],
      none,
    );

    expect(rows[0]).toMatchObject({ kind: 'edit', diff: { added: 8, removed: 3 }, label: 'Edited src/x.ts (2 edits)' });
  });

  it('omits the total when any member has no trustworthy counts', () => {
    const rows = buildCompactRows([edit('a', ['+a', '-b']), edit('b', null)], none);

    expect(rows[0]).not.toHaveProperty('diff');
  });

  it('counts a write the way its card does: the patch additions, else the lines written', () => {
    const write = (args: Record<string, unknown>, result?: unknown) =>
      buildCompactRows(
        [
          keyed('w', {
            toolName: 'Write',
            args: { file_path: 'a.txt', ...args },
            result: (result ?? { content: '', isError: false }) as never,
          }),
        ],
        none,
      )[0];

    expect(write({ content: 'one\ntwo\nthree' })).toMatchObject({
      label: 'Wrote a.txt',
      diff: { added: 3, removed: 0 },
    });
    expect(write({ content: 'x' }, patch(['+a', '+b', '-c']))).toMatchObject({ diff: { added: 2, removed: 1 } });
    expect(write({})).not.toHaveProperty('diff');
  });
});

describe('timing', () => {
  it('takes supplied timing for a single call and drops invalid or merged timing', () => {
    const timed = keyed('a', { timing: { startedAt: 1000, completedAt: 3000 } });
    expect(buildCompactRows([timed], none)[0]).toMatchObject({ timing: { startedAt: 1000, completedAt: 3000 } });
    expect(buildCompactRows([keyed('a', { timing: { startedAt: 5, completedAt: 1 } })], none)[0]).not.toHaveProperty(
      'timing',
    );
    expect(
      buildCompactRows([timed, keyed('b', { timing: { startedAt: 1, completedAt: 2 } })], none)[0],
    ).not.toHaveProperty('timing');
  });

  it('reports a Codex duration only for a finished call', () => {
    const done = keyed('a', { toolName: 'Bash', args: { command: 'ls' }, codex: { reportedDurationMs: 1500 } });
    const running = keyed('b', {
      toolName: 'Bash',
      args: { command: 'ls' },
      status: 'in_progress',
      result: undefined,
      codex: { reportedDurationMs: 1500 },
    });

    expect(buildCompactRows([done], none)[0]).toMatchObject({ reportedDurationMs: 1500 });
    expect(buildCompactRows([running], none)[0]).not.toHaveProperty('reportedDurationMs');
  });
});
