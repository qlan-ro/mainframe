/** A live chat's controls follow the settings its session lists on this window's connection. */
import { afterEach, expect, it } from 'vitest';
import { api, effortNames, modelRow, openModelMenu, renderToolbar } from './toolbar-rig';
import { act, fireEvent, screen } from '@testing-library/react';
import type { SessionConfigOption } from '@qlan-ro/mainframe-types';
import { getAcpFacadeClient, resetAcpFacadeClients } from '@/lib/daemon/acp-clients';

const chip = () => screen.getByTestId('composer-model-permission-select');
const select = (configId: string, currentValue: string, ids: string[]): SessionConfigOption => ({
  type: 'select',
  configId,
  name: configId,
  currentValue,
  options: ids.map((value) => ({ value, name: value })),
});
const flag = (configId: string, currentValue: boolean): SessionConfigOption => ({
  type: 'boolean',
  configId,
  name: configId,
  currentValue,
});

/** A peer's change as this connection receives it, or the session leaving the connection. */
const sessionList = (list: SessionConfigOption[] | null) =>
  act(() => {
    const store = getAcpFacadeClient('claude').config;
    if (list) store.replace('chat-a', list);
    else store.forget('chat-a');
  });

const FROM_PEER = [
  select('model', 'opus', ['default', 'opus']),
  select('effort', 'max', ['high', 'max']),
  select('mode', 'acceptEdits', ['default', 'acceptEdits', 'yolo']),
  flag('plan', true),
];

afterEach(() => resetAcpFacadeClients());

it('shows a peer’s settings and choices as soon as the session lists them, without reading the chat again', async () => {
  renderToolbar({ model: 'sonnet', effort: 'high', permissionMode: 'default' });
  expect(chip()).toHaveAccessibleName('Model and permissions: Claude · Sonnet 4.5 High · Interactive');

  sessionList(FROM_PEER);

  expect(chip()).toHaveAccessibleName('Model and permissions: Claude · Opus 5 Maximum · Planning · then Auto-Edits');
  expect(api.rereadChat).not.toHaveBeenCalled();
  await openModelMenu();
  expect(modelRow('opus')).toBeInTheDocument();
  expect(screen.queryByTestId('composer-model-select-option-sonnet')).toBeNull();
});

it('returns to the chat record once the session leaves this connection', () => {
  renderToolbar({ model: 'sonnet', effort: 'high', permissionMode: 'default' });
  sessionList(FROM_PEER);

  sessionList(null);

  expect(chip()).toHaveAccessibleName('Model and permissions: Claude · Sonnet 4.5 High · Interactive');
});

it('offers only the efforts and features the session lists for the next turn’s model', async () => {
  renderToolbar({ model: 'sonnet', effort: 'high', permissionMode: 'default' });
  sessionList([select('model', 'opus', ['opus']), select('effort', 'max', ['xhigh', 'max'])]);

  await openModelMenu();

  expect(effortNames(screen.getByTestId('composer-model-opus-tuning'))).toEqual(['Extra-high', 'Max']);
  expect(screen.queryByTestId('composer-model-opus-effort-high')).toBeNull();
  expect(screen.queryByTestId('composer-model-opus-feature-ultracode')).toBeNull();
});

it('lists the next turn’s model with only the efforts its session offers', async () => {
  renderToolbar({ model: 'sonnet', effort: 'high', permissionMode: 'default' });
  sessionList([select('model', 'opus', ['sonnet', 'opus']), select('effort', 'max', ['xhigh', 'max'])]);

  await openModelMenu();
  fireEvent.pointerMove(modelRow('opus'));

  expect(screen.getByTestId('composer-model-opus-bar-xhigh')).toBeInTheDocument();
  expect(screen.queryByTestId('composer-model-opus-bar-high')).toBeNull();
});
