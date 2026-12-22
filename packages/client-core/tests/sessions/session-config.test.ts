import { describe, expect, it } from 'vitest';
import type { SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';
import { RpcError } from '../../src/acp-rpc-error';
import {
  applyConfigValues,
  draftConfigValues,
  readConfigOptions,
  setConfigOption,
} from '../../src/sessions/session-config';

const choice = (value: string) => ({ value, name: value });

/** A fictional session whose Ultracode locks effort to `xhigh`, refusing what it does not list as the daemon does. */
function session(state: { model: string; effort: string; ultracode: boolean }) {
  const sent: Array<[string, SessionConfigValue]> = [];
  const list = (): SessionConfigOption[] => [
    { configId: 'model', name: 'Model', type: 'select', currentValue: state.model, options: [choice('fixture-swift')] },
    {
      configId: 'effort',
      name: 'Effort',
      type: 'select',
      currentValue: state.effort,
      options: (state.ultracode ? ['xhigh'] : ['low', 'high', 'xhigh']).map(choice),
    },
    { configId: 'ultracode', name: 'Ultracode', type: 'boolean', currentValue: state.ultracode },
  ];
  const set = async (configId: string, value: SessionConfigValue) => {
    sent.push([configId, value]);
    const option = list().find((candidate) => candidate.configId === configId);
    const offered = option?.type === 'select' && option.options.some((entry) => entry.value === value);
    if (configId === 'effort' && offered) state.effort = value as string;
    else if (configId === 'ultracode' && typeof value === 'boolean') {
      state.ultracode = value;
      if (value) state.effort = 'xhigh';
    } else throw new RpcError(-32602, `${String(value)} is not a value of ${configId}`);
    return list();
  };
  return { list, set, sent };
}

describe('session/set_config_option', () => {
  it.each([
    ['a select value', 'effort', 'high', { type: 'id', value: 'high' }],
    ['a boolean', 'plan', true, { type: 'boolean', value: true }],
  ])('sends %s with its type and returns the readable options', async (_name, configId, value, typed) => {
    const sent: unknown[] = [];
    const readable = { configId: 'plan', name: 'Plan', type: 'boolean', currentValue: true };
    const connection = {
      async sendRequest(method: string, params?: unknown) {
        sent.push([method, params]);
        return { configOptions: [readable, { configId: 'later', type: 'slider', currentValue: 3 }] };
      },
    };
    await expect(setConfigOption(connection, 'chat-1', configId, value)).resolves.toEqual([readable]);
    expect(sent).toEqual([['session/set_config_option', { sessionId: 'chat-1', configId, ...typed }]]);
  });

  it('passes a refusal through with its code', async () => {
    const connection = {
      async sendRequest(): Promise<unknown> {
        throw new RpcError(-32602, 'Model unavailable');
      },
    };
    await expect(setConfigOption(connection, 'chat-1', 'model', 'fixture-deep')).rejects.toMatchObject({
      code: -32602,
      message: 'Model unavailable',
    });
  });

  it('reads a setup reply without options as an empty list', () => {
    expect(readConfigOptions(undefined)).toEqual([]);
  });
});

describe('applying chosen values', () => {
  it.each<[string, { effort: string; ultracode: boolean }, Array<[string, SessionConfigValue]>, unknown[]]>([
    [
      'sends only real changes, skipping settings the session lacks',
      { effort: 'low', ultracode: false },
      [
        ['model', 'fixture-swift'],
        ['effort', 'high'],
        ['fast', true],
      ],
      [['effort', 'high']],
    ],
    [
      'waits on an effort Ultracode locks until Ultracode is off',
      { effort: 'xhigh', ultracode: true },
      [
        ['effort', 'high'],
        ['ultracode', false],
      ],
      [
        ['ultracode', false],
        ['effort', 'high'],
      ],
    ],
    [
      'lets Ultracode take the effort it forces',
      { effort: 'low', ultracode: false },
      [
        ['effort', 'high'],
        ['ultracode', true],
      ],
      [
        ['effort', 'high'],
        ['ultracode', true],
      ],
    ],
  ])('%s', async (_name, state, values, expected) => {
    const fake = session({ model: 'fixture-swift', ...state });
    const final = await applyConfigValues(fake.set, fake.list(), values);
    expect(fake.sent).toEqual(expected);
    expect(final).toEqual(fake.list());
  });

  it('still sends a value nothing opened, so the daemon says why', async () => {
    const fake = session({ model: 'fixture-swift', effort: 'xhigh', ultracode: true });
    await expect(applyConfigValues(fake.set, fake.list(), [['effort', 'low']])).rejects.toMatchObject({
      code: -32602,
    });
  });

  it('orders a draft’s fields as the list does and leaves unset ones alone', () => {
    const draft = { planMode: true, permissionMode: 'acceptEdits' as const, effort: null, fast: false, model: 'm' };
    expect(draftConfigValues(draft)).toEqual([
      ['model', 'm'],
      ['fast', false],
      ['mode', 'acceptEdits'],
      ['plan', true],
    ]);
    expect(draftConfigValues({ permissionMode: 'plan' })).toEqual([['plan', true]]);
  });
});
