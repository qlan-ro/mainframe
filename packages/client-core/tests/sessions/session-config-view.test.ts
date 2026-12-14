import { describe, expect, it } from 'vitest';
import type { AdapterInfo, SessionConfigOption } from '@qlan-ro/mainframe-types';
import {
  readSessionConfig,
  withSessionCaps,
  withSessionConfig,
  withSessionModels,
} from '../../src/sessions/session-config-view';
import { makeChat } from './view-model/__tests__/session-chat-fixtures';

const values = (...ids: string[]) => ids.map((value) => ({ value, name: value.toUpperCase() }));
const select = (configId: string, currentValue: string, ids: string[], meta?: object): SessionConfigOption => ({
  type: 'select',
  configId,
  name: configId,
  currentValue,
  options: values(...ids),
  ...(meta ? { _meta: { '_mainframe.dev': meta } } : {}),
});
const flag = (configId: string, currentValue: boolean): SessionConfigOption => ({
  type: 'boolean',
  configId,
  name: configId,
  currentValue,
});
const mode = (current: string, requested?: string) =>
  select('mode', current, ['default', 'acceptEdits', 'yolo'], requested ? { requested } : undefined);

const record = makeChat({ model: 'sonnet', fast: false, permissionMode: 'default' });

describe('withSessionConfig', () => {
  it.each([
    {
      name: 'the list wins over a stale record',
      chat: record,
      list: [
        select('model', 'opus', ['default', 'opus']),
        select('effort', 'high', ['low', 'high']),
        flag('fast', true),
      ],
      expected: { model: 'opus', sessionEffort: 'high', fast: true },
    },
    {
      name: 'a model left to the provider keeps the record’s spelling',
      chat: { ...record, model: undefined },
      list: [select('model', 'default', ['default', 'opus'])],
      expected: { model: undefined, sessionEffort: null },
    },
    {
      name: 'a peer returning the model to the provider replaces a chosen one',
      chat: record,
      list: [select('model', 'default', ['default', 'opus'])],
      expected: { model: 'default' },
    },
    {
      name: 'the provider default effort reads as not known',
      chat: record,
      list: [select('effort', 'default', ['default', 'low'])],
      expected: { sessionEffort: null },
    },
    {
      name: 'a mode the CLI reports keeps the requested one',
      chat: record,
      list: [mode('acceptEdits', 'yolo'), flag('plan', false)],
      expected: { permissionMode: 'yolo', effectivePermissionMode: 'acceptEdits', planMode: false },
    },
    {
      name: 'requested planning stays the record’s once the CLI reports a mode',
      chat: { ...record, effectivePermissionMode: 'default' as const, planMode: true },
      list: [mode('default'), flag('plan', false)],
      expected: { permissionMode: 'default', effectivePermissionMode: 'default', planMode: true },
    },
    {
      name: 'planning nobody reported yet stays a request',
      chat: record,
      list: [mode('acceptEdits'), flag('plan', true)],
      expected: { permissionMode: 'acceptEdits', effectivePermissionMode: undefined, planMode: true },
    },
    {
      name: 'a reported plan shows as the effective mode',
      chat: { ...record, effectivePermissionMode: 'default' as const, planMode: false },
      list: [mode('acceptEdits'), flag('plan', true)],
      expected: { permissionMode: 'acceptEdits', effectivePermissionMode: 'plan', planMode: false },
    },
  ])('$name', ({ chat, list, expected }) => {
    expect(withSessionConfig(chat, readSessionConfig(list))).toMatchObject(expected);
  });
});

describe('the session’s catalog', () => {
  const adapter = {
    id: 'claude',
    models: [
      { id: 'opus', label: 'Opus', description: 'catalog text' },
      { id: 'sonnet', label: 'Sonnet' },
    ],
    capabilities: { planMode: true, autoMode: false },
  } as unknown as AdapterInfo;

  it('lists the offered models with their catalog details, then the ones only the session knows', () => {
    const grouped: SessionConfigOption = {
      type: 'select',
      configId: 'model',
      name: 'Model',
      currentValue: 'custom-1',
      options: [
        { groupId: 'current', name: 'Current', options: values('default', 'opus') },
        { groupId: 'older', name: 'Older', options: values('custom-1') },
      ],
    };
    const view = readSessionConfig([grouped, select('mode', 'auto', ['default', 'auto'])]);

    const live = withSessionModels(adapter, view);

    expect(live.models).toEqual([
      { id: 'opus', label: 'Opus', description: 'catalog text' },
      { id: 'custom-1', label: 'CUSTOM-1' },
    ]);
    expect(live.capabilities).toMatchObject({ planMode: false, autoMode: true, noUnattended: true });
  });

  it.each([
    {
      name: 'efforts and features follow the list',
      list: [select('effort', 'low', ['low', 'high']), flag('fast', false)],
      expected: { supportedEfforts: ['low', 'high'], supportsFast: true, supportsUltracode: false },
    },
    {
      name: 'Ultracode keeps the catalog’s levels for the locked effort',
      list: [select('effort', 'xhigh', ['xhigh']), flag('ultracode', true)],
      expected: { supportedEfforts: ['low', 'medium', 'xhigh'], supportsUltracode: true },
    },
    {
      name: 'a model without effort control offers none',
      list: [flag('adaptive_thinking', true)],
      expected: { supportedEfforts: [], supportsAdaptiveThinking: true, supportsFast: false },
    },
  ])('$name', ({ list, expected }) => {
    const catalog = { id: 'opus', label: 'Opus', supportedEfforts: ['low', 'medium', 'xhigh'] as const };
    expect(
      withSessionCaps({ ...catalog, supportedEfforts: [...catalog.supportedEfforts] }, readSessionConfig(list)),
    ).toMatchObject(expected);
  });
});
