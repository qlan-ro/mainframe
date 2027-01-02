import { expect, it } from 'vitest';
import { decodeEmbedEvent } from '../../../lib/transcript-bridge';
import { useSessionCommandsStore } from '../../../store/session-commands';
import { useSessionConfigStore } from '../../../store/session-config';
import { receiveSessionLists } from './session-lists';

const fast = { type: 'boolean', configId: 'fast', name: 'Fast', currentValue: true };
const review = { name: 'review', description: 'Review', origin: { source: 'skill' } };
/** A page event as the WebView delivers it, received while `first` is open. */
const page = (event: object) => {
  const decoded = decodeEmbedEvent(JSON.stringify({ version: 1, secret: 'secret', ...event }), 'secret');
  if (decoded) receiveSessionLists(decoded, 'first');
};

it('hands the open chat’s session settings to the composer, and drops them when a new page starts', () => {
  page({ type: 'config', chatId: 'other', adapterId: 'claude', configOptions: [fast] });
  expect(useSessionConfigStore.getState().options).toBeNull();

  page({ type: 'config', chatId: 'first', adapterId: 'claude', configOptions: [fast] });
  expect(useSessionConfigStore.getState()).toMatchObject({ chatId: 'first', adapterId: 'claude', options: [fast] });

  page({ type: 'ready' });
  expect(useSessionConfigStore.getState().options).toBeNull();
});

it('hands the open chat’s commands to the picker, an empty list as none, and drops them when the session or page goes', () => {
  const held = () => useSessionCommandsStore.getState();
  page({ type: 'commands', chatId: 'other', commands: [review] });
  expect(held().commands).toBeNull();

  page({ type: 'commands', chatId: 'first', commands: [review] });
  expect(held()).toEqual({ chatId: 'first', commands: [review] });

  page({ type: 'commands', chatId: 'first', commands: [] });
  expect(held()).toEqual({ chatId: 'first', commands: [] });

  page({ type: 'commands', chatId: 'first', commands: null });
  expect(held()).toEqual({ chatId: 'first', commands: null });

  page({ type: 'commands', chatId: 'first', commands: [review] });
  page({ type: 'ready' });
  expect(held().commands).toBeNull();
});
