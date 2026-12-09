import { describe, it, expect } from 'vitest';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import type { ThreadListEntry } from '@/features/sessions/view-model/chat-to-thread-custom';
import { toTabEntry } from '../tab-entry';

const adapter = (id: string, fork: boolean): AdapterInfo => ({
  id,
  name: id,
  description: '',
  installed: true,
  models: [],
  capabilities: { planMode: true, fork },
});
const ADAPTERS = { claude: adapter('claude', true), codex: adapter('codex', false) };

const ofItems = (id: string, items: ThreadListEntry[]) => toTabEntry(id, items, new Map(), id, false, ADAPTERS);
const ofCustom = (custom: Record<string, unknown>) =>
  ofItems('chat-a', [{ id: 'chat-a', status: 'regular', custom: { projectId: 'p', adapterId: 'claude', ...custom } }]);

describe('toTabEntry', () => {
  it.each(['hasPending', 'sideChatWaiting', 'delegatedWaiting'])('needs you while %s', (field) => {
    expect(ofCustom({ [field]: true }).status).toBe('waiting');
  });

  it('puts needing you ahead of running, and is idle for a draft with no entry', () => {
    expect(ofCustom({ displayStatus: 'working', delegatedWaiting: true }).status).toBe('waiting');
    expect(ofCustom({ displayStatus: 'working' }).status).toBe('working');
    expect(ofItems('__LOCALID_1', []).status).toBe('idle');
  });

  it.each<[string, string, ThreadListEntry[], string]>([
    ['a tab with no entry', '__LOCALID_1', [], 'New Session'],
    ['an untitled status-new entry', '__LOCALID_1', [{ id: '__LOCALID_1', status: 'new' }], 'New Session'],
    ['an untitled session', 'chat-a', [{ id: 'chat-a', status: 'regular' }], 'Untitled'],
  ])('titles %s', (_, id, items, title) => {
    expect(ofItems(id, items).title).toBe(title);
  });

  const IDLE = { vendorSessionId: 'sess-1', transcriptMissing: false, directoryMissing: false, isRunning: false };
  it.each<[string, Record<string, unknown>, boolean]>([
    ['an idle Claude chat with a provider session', { ...IDLE, hasPending: false }, true],
    ['an adapter without the fork capability', { ...IDLE, adapterId: 'codex' }, false],
    ['a chat with no provider session', { ...IDLE, vendorSessionId: undefined }, false],
    ['a running chat', { ...IDLE, isRunning: true }, false],
    ['a chat waiting on a pending gate', { ...IDLE, hasPending: true }, false],
  ])('fork availability for %s', (_, custom, enabled) => {
    expect(ofCustom(custom).forkAvailability.enabled).toBe(enabled);
  });

  it('cannot fork a draft with no entry yet', () => {
    expect(ofItems('__LOCALID_1', []).forkAvailability).toEqual({ enabled: false, reason: 'Nothing to fork yet' });
  });
});
