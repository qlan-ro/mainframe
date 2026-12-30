import { describe, expect, it } from 'vitest';
import { rowName, toolRowFacts } from '../../../../../src/transcript/view-model/turn/tool-row';
import { settledStatus } from '../../../../../src/transcript/view-model/turn/tool-status';
import type { ToolPart, ToolStatus } from '../../../../../src/transcript/view-model/turn/types';
import { bash, call } from './fixtures';

const row = (part: ToolPart, status: ToolStatus = 'success') => {
  const { verb, target, mono, where, receipt, diff } = toolRowFacts(part, status);
  return { verb, target, mono, where, receipt, diff };
};

describe('verb, target and receipt by tool', () => {
  it.each<[string, ToolPart, Partial<ReturnType<typeof row>>]>([
    [
      'read',
      call('Read', { file_path: 'src/a.ts' }, { result: 'one\ntwo\n' }),
      { verb: 'Read', target: 'src/a.ts', receipt: '2 lines' },
    ],
    ['one line', call('Read', { file_path: 'a' }, { result: 'one' }), { receipt: '1 line' }],
    ['blank lines around', call('Read', { file_path: 'a' }, { result: '\none\n\n' }), { receipt: '3 lines' }],
    ['image', call('Read', { file_path: 'a.png' }, { result: { content: '', images: [{}] } }), { receipt: 'image' }],
    [
      'truncated read',
      call('Read', { file_path: 'a' }, { result: { content: 'x\ny', truncated: true, fullBytes: 9 } }),
      { receipt: undefined },
    ],
    [
      'new file',
      call('Write', { file_path: 'a.rs', content: 'x\ny' }, { result: 'File created successfully at: a.rs' }),
      { verb: 'Wrote', receipt: 'new · 2 lines', diff: undefined },
    ],
    [
      'edit',
      call('Edit', { file_path: 'a.rs', old_string: 'a', new_string: 'b\nc' }),
      { verb: 'Edited', receipt: undefined, diff: { added: 2, removed: 1 } },
    ],
    [
      'grep',
      call('Grep', { pattern: 'resets_at', path: 'packages' }, { result: 'a:1\nb:2\nc:3' }),
      { verb: 'Searched', target: '"resets_at"', where: 'in packages', receipt: '3 matches' },
    ],
    ['grep files', call('Grep', { pattern: 'x' }, { result: 'Found 2 files\na\nb' }), { receipt: '2 files' }],
    ['grep nothing', call('Grep', { pattern: 'x' }, { result: 'No matches found' }), { receipt: 'no matches' }],
    [
      'glob',
      call('Glob', { pattern: '**/*.rs' }, { result: 'a\nb' }),
      { verb: 'Found', target: '**/*.rs', receipt: '2 files' },
    ],
    ['ls', call('LS', { path: 'crates' }, { result: 'a\nb\nc' }), { verb: 'Listed', receipt: '3 entries' }],
    ['command', bash('cargo test'), { verb: 'Ran', target: 'cargo test', mono: true, receipt: 'exit 0' }],
    [
      'background',
      bash('', { args: { command: 'pnpm dev', run_in_background: true } }),
      { receipt: 'in the background' },
    ],
    [
      'moved to the background by the CLI',
      bash('pnpm dev', { result: 'Command running in background with ID: b1. Output is being written to: /tmp/o' }),
      { receipt: 'in the background' },
    ],
    ['web search', call('WebSearch', { query: 'codex' }), { verb: 'Searched the web', target: '"codex"' }],
    ['fetch', call('WebFetch', { url: 'https://example.com/a' }), { verb: 'Fetched', target: 'example.com/a' }],
    ['mcp', call('mcp__github__get_issue', {}), { verb: 'Called', target: 'get_issue', where: 'on Github' }],
    [
      'mcp images',
      call('mcp__playwright__shot', {}, { result: { content: '', images: [{}, {}] } }),
      { receipt: '2 images' },
    ],
    ['unregistered', call('docs__search', {}), { verb: 'Called', target: 'docs__search', where: undefined }],
    [
      'agent',
      call('Task', { subagent_type: 'code-reviewer', description: 'Review it' }),
      { verb: 'code-reviewer', target: 'Review it', mono: false },
    ],
    ['codex agent', call('CollabAgent', { prompt: 'Explore' }), { verb: 'Codex agent', target: 'Explore' }],
    [
      'codex agent nickname',
      call('CollabAgent', { prompt: 'Explore', description: 'Map it', agentName: 'Maxwell' }),
      { verb: 'Maxwell', target: 'Map it' },
    ],
    ['codex agent blank nickname', call('CollabAgent', { prompt: 'Explore', agentName: ' ' }), { verb: 'Codex agent' }],
    [
      'delegate',
      call('mcp__mainframe__delegate_task', { title: 'Check it', task: 'long' }),
      { verb: 'Delegated', target: 'Check it', mono: false },
    ],
    ['workflow', call('Workflow', { name: 'review' }), { verb: 'Started workflow', target: 'review' }],
    [
      'a step copied with a moved chat',
      call('imported_step', { tool: 'Edit' }, { result: '1 line changed' }),
      { verb: 'Called', target: 'Edit' },
    ],
    [
      'a copied step of another server',
      call('imported_step', { tool: 'mcp__linear__get_issue' }, { result: 'ok' }),
      { verb: 'Called', target: 'get_issue', where: 'on Linear' },
    ],
    [
      'private draft',
      call(
        'mcp__mainframe__artifact_create',
        { title: 'Report', entrypoint: 'index.html' },
        { result: '{"artifactId":"d1","title":"Report","revision":2}' },
      ),
      { verb: 'Saved draft', target: 'Report', mono: false, receipt: 'private' },
    ],
  ])('%s', (_name, part, expected) => expect(row(part)).toMatchObject(expected));

  it('says what Codex reported a command did', () => {
    const part = bash('sed -n 1,9p a.rs', {
      providerMetadata: {
        codex: { commandActions: [{ type: 'read', command: 'sed', name: 'a.rs', path: 'src/a.rs' }] },
      },
    });
    expect(row(part)).toMatchObject({ verb: 'Read', target: 'src/a.rs', receipt: undefined });
  });
});

describe('verb and receipt by status', () => {
  it.each<[ToolStatus, string, string | undefined]>([
    ['running', 'Running', undefined],
    ['success', 'Ran', 'exit 0'],
    ['stopped', 'Ran', 'stopped'],
    // shadcn's Tool recipe: "Denied …", with nothing to say it failed or stopped.
    ['denied', 'Denied running', undefined],
    // The question is the gate's card: the row runs while it waits (T1k).
    ['awaiting-approval', 'Running', undefined],
    ['unknown', 'Ran', 'no result'],
  ])('%s', (status, verb, receipt) => expect(row(bash('x'), status)).toMatchObject({ verb, receipt }));

  it('states the exit code of a failed command when it has one', () => {
    expect(row(bash('x', { result: 'Exit code 2\nboom', isError: true }), 'failed').receipt).toBe('exit 2');
  });

  it('says the disk is full instead of a code that explains nothing', () => {
    const result = 'Exit code 101\nerror: No space left on device (os error 28)';
    expect(row(bash('x', { result, isError: true }), 'failed').receipt).toBe('the disk is full');
    const write = call('Write', {}, { result: 'ENOSPC: no space left on device, write', isError: true });
    expect(row(write, 'failed').receipt).toBe('the disk is full');
  });

  it('says once that a call failed: in the verb, or behind a name that leaves it out', () => {
    const failed = (part: Parameters<typeof row>[0]) => {
      const { verb, receipt } = row(part, 'failed');
      return [verb, receipt];
    };
    expect(failed(bash('x', { result: 'boom', isError: true }))).toEqual(['Failed to run', undefined]);
    expect(failed(call('mcp__a__b', {}, { isError: true }))).toEqual(['Failed to call', undefined]);
    expect(failed(call('Task', { subagent_type: 'Explore' }, { isError: true }))).toEqual(['Explore', 'failed']);
  });

  it('claims no change for an edit that failed or was denied', () => {
    const edit = call('Edit', { file_path: 'a', old_string: 'a', new_string: 'b' });
    expect(row(edit, 'failed').diff).toBeUndefined();
    expect(row(edit, 'denied')).toMatchObject({ verb: 'Denied editing', target: 'a', diff: undefined });
  });
});

it('names the row in one sentence, stripped of control characters', () => {
  expect(rowName({ verb: 'Searched', target: '"a\u001b[31mb"', where: 'in src' })).toBe('Searched "ab" in src');
});

describe('a command that says what it is for', () => {
  const described = call('Bash', {
    command: 'for i in $(seq 1 12); do az repos pr list; done',
    description: 'Wait for the check',
  });

  it('is named by that, not by its command line', () => {
    expect(row(described)).toMatchObject({ verb: 'Wait', target: 'for the check', mono: false });
    expect(rowName(row(described, 'running'))).toBe('Wait for the check');
    expect(rowName(toolRowFacts(described, 'success'))).toBe('Wait for the check');
  });

  it('shows the command itself where the viewer decides on it', () => {
    expect(row(described, 'awaiting-approval')).toMatchObject({
      verb: 'Running',
      target: 'for i in $(seq 1 12); do az repos pr list; done',
      mono: true,
    });
    expect(row(described, 'denied')).toMatchObject({ verb: 'Denied running', mono: true });
  });
});

describe('a bare command line on a touch screen', () => {
  const touch = { describeCommands: true };
  const compound = `/bin/zsh -lc 'cd examples && git status -sb | head -5; tail -4 build.log'`;
  const words = { verb: 'Check', target: 'Git status and read build.log', mono: false };

  it.each<[string, ToolStatus, Partial<ReturnType<typeof row>>]>([
    ['running', 'running', { ...words, receipt: undefined }],
    ['settled', 'success', { ...words, receipt: 'exit 0' }],
    ['failed', 'failed', { ...words, receipt: 'exit 2' }],
    ['stopped', 'stopped', { ...words, receipt: 'stopped' }],
  ])('is named by what it does while %s, with its own receipt', (_what, status, expected) => {
    const part = bash(compound, { result: status === 'failed' ? 'Exit code 2\nboom' : 'ok' });
    const { verb, target, mono, receipt } = toolRowFacts(part, status, touch);
    expect({ verb, target, mono, receipt }).toEqual(expected);
  });

  it('keeps the command line on desktop', () => {
    expect(row(bash(compound))).toMatchObject({ verb: 'Ran', target: compound, mono: true });
  });

  it('shows the command itself where the viewer decides on it', () => {
    expect(toolRowFacts(bash(compound), 'awaiting-approval', touch)).toMatchObject({ verb: 'Running', mono: true });
    expect(toolRowFacts(bash(compound), 'denied', touch)).toMatchObject({ target: compound, mono: true });
  });

  it.each<[string, ToolPart, string]>([
    ['its description', call('Bash', { command: 'pnpm test', description: 'Run the UI tests' }), 'Run the UI tests'],
    [
      'what Codex said it read',
      bash('sed -n 1,9p a.rs', {
        providerMetadata: { codex: { commandActions: [{ type: 'read', command: 'sed', name: 'a.rs', path: 'a.rs' }] } },
      }),
      'Read a.rs',
    ],
  ])('prefers %s', (_what, part, name) => {
    expect(rowName(toolRowFacts(part, 'success', touch))).toBe(name);
  });
});

describe('Computer Use', () => {
  const tool = (name: string, args: Record<string, unknown>, result?: unknown, isError = false) =>
    call(`mcp__mainframe__computer_${name}`, args, {
      result: (typeof result === 'string' ? result : JSON.stringify(result)) as ToolPart['result'],
      isError,
      ...(result === undefined && { status: { type: 'running' } }),
    });
  const notes = { name: 'Notes', bundleId: 'com.apple.Notes' };
  const ask = { app: 'com.apple.Notes', mode: 'seeAndControl' };
  const no = "computer_unavailable: The person said no. Don't ask again unless they tell you to.";

  it.each<[string, ToolPart, ToolStatus, string]>([
    ['a look', tool('observe', {}, 'Looked at Notes'), 'success', 'Looked at Notes'],
    ['a look that runs', tool('observe', {}), 'running', 'Looking at the app'],
    ['a look that failed', tool('observe', {}, 'computer_unavailable: x', true), 'failed', 'Failed to look at the app'],
    ['an action', tool('act', { actionCount: 1 }, 'Pressed Save in Notes'), 'success', 'Pressed Save in Notes'],
    [
      'a refused action',
      tool('act', {}, 'Tried an action in Notes: refused'),
      'failed',
      'Tried an action in Notes | refused',
    ],
    [
      'an unknown result',
      tool('act', {}, 'Typed text, pressed Save in Notes, then result unknown'),
      'unknown',
      'Typed text, pressed Save in Notes | result unknown',
    ],
    ['a question', tool('request_app', ask), 'running', 'Asking to see and control com.apple.Notes'],
    ['a question by path', tool('request_app', { app: '/Applications/My App.app' }), 'running', 'Asking to see My App'],
    [
      'an open question',
      tool('request_app', ask, { state: 'waitingForApproval' }),
      'success',
      'Asked to see and control com.apple.Notes | not answered yet',
    ],
    [
      'an approval for less than was asked',
      tool('request_app', ask, { state: 'active', app: notes, mode: 'seeOnly' }),
      'success',
      'Allowed to see Notes',
    ],
    ['a no', tool('request_app', ask, no, true), 'failed', 'Asked to see and control com.apple.Notes | you said no'],
    [
      'a status',
      tool('status', {}, { state: 'helperMissing' }),
      'success',
      'Checked Computer Use | helper not running',
    ],
    ['a release', tool('release', {}, { released: true }), 'success', 'Gave back the app'],
  ])('%s', (_name, part, status, expected) => {
    expect(settledStatus(part, new Set(), status === 'running')).toBe(status);
    const facts = toolRowFacts(part, status);
    expect([rowName(facts), facts.receipt].filter(Boolean).join(' | ')).toBe(expected);
  });
});
