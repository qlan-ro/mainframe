import { expect, it } from 'vitest';
import { decodeEmbedEvent } from '../../../lib/transcript-bridge';
import { useSessionConfigStore } from '../../../store/session-config';
import { receiveSessionLists } from './session-lists';

const fast = { type: 'boolean', configId: 'fast', name: 'Fast', currentValue: true };
/** A page event as the WebView delivers it, received while `first` is open. */
const page = (event: object) => {
  const decoded = decodeEmbedEvent(JSON.stringify({ version: 1, ...event }));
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
