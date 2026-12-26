import { describe, expect, it } from 'vitest';
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { newSession, resumeSession } from '../../src/acp-session-requests';
import { SessionCommandStore, matchSlashCommand } from '../../src/sessions/session-commands';
import { slashListFromSession } from '../../src/sessions/slash-list';

function client() {
  const listeners: Array<(sessionId: string, update: SessionUpdate) => void> = [];
  const store = new SessionCommandStore((listener) => {
    listeners.push(listener);
    return () => {};
  });
  const update = (sessionId: string, availableCommands: unknown[]) =>
    listeners.forEach((listener) =>
      listener(sessionId, { sessionUpdate: 'available_commands_update', availableCommands } as SessionUpdate),
    );
  const replying = (reply: unknown) => ({
    async sendRequest(_method: string, _params?: unknown, onSuccess?: (result: unknown) => void) {
      onSuccess?.(reply);
      return reply;
    },
  });
  return { store, update, replying };
}

const builtin = {
  type: 'command',
  name: 'launch-config',
  description: 'Generate launch.json',
  input: { type: 'text', hint: 'additional instructions (optional)' },
  _meta: { '_mainframe.dev': { source: 'mainframe' } },
};
const skill = {
  type: 'command',
  name: 'review',
  description: 'Review the diff',
  _meta: { '_mainframe.dev': { source: 'skill', adapterId: 'claude', displayName: 'Review', scope: 'project' } },
};

describe('session commands', () => {
  it('shows the hint a command or skill declares, not the general text an input falls back to', async () => {
    const { store, replying } = client();
    const input = { type: 'text', hint: 'arguments (optional)' };
    const withHint = (entry: typeof builtin | typeof skill, argumentHint: string) => ({
      ...entry,
      name: `${entry.name}-hinted`,
      _meta: { '_mainframe.dev': { ...entry._meta['_mainframe.dev'], argumentHint } },
    });
    const availableCommands = [
      { ...builtin, input },
      withHint(builtin, '<file>'),
      { ...skill, input },
      withHint(skill, '[pr]'),
    ];
    await newSession(replying({ sessionId: 's1', availableCommands }), { cwd: '/garden' }, { commands: store });
    const { commands, skills } = slashListFromSession(store.get('s1') ?? [], []);
    expect([...commands, ...skills].map((entry) => [entry.name, entry.argumentHint])).toEqual([
      ['launch-config', undefined],
      ['launch-config-hinted', '<file>'],
      ['review', undefined],
      ['review-hinted', '[pr]'],
    ]);
  });

  it('takes each setup reply’s list, then every update replaces it in full', async () => {
    const { store, update, replying } = client();
    await newSession(
      replying({ sessionId: 's1', availableCommands: [builtin] }),
      { cwd: '/garden' },
      { commands: store },
    );
    expect(store.get('s1')).toEqual([
      {
        name: 'launch-config',
        description: 'Generate launch.json',
        hint: 'additional instructions (optional)',
        origin: { source: 'mainframe' },
      },
    ]);

    update('s1', [skill, { type: 'future_kind', name: 'x', description: '' }]);
    expect(store.get('s1')).toEqual([
      {
        name: 'review',
        description: 'Review the diff',
        origin: { source: 'skill', adapterId: 'claude', displayName: 'Review', scope: 'project' },
      },
    ]);

    await resumeSession(replying({}), { sessionId: 's1', cwd: '/garden' }, null, { commands: store });
    expect(store.get('s1')).toEqual([]);
    expect(store.get('s2')).toBeUndefined();
  });
});

describe('matchSlashCommand', () => {
  const listed = [{ name: 'launch-config' }];
  it.each([
    ['the name alone', '/launch-config', { name: 'launch-config' }],
    [
      'the name and input',
      '/launch-config  only the api\nand the web',
      { name: 'launch-config', input: 'only the api\nand the web' },
    ],
    ['a longer name', '/launch-configx', null],
    ['an unlisted name', '/deploy now', null],
    ['text before the slash', ' /launch-config', null],
    ['a lone slash', '/', null],
  ])('%s', (_case, text, expected) => {
    expect(matchSlashCommand(text, listed)).toEqual(expected);
  });
});
